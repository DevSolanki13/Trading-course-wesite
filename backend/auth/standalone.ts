import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { getPostgresPool, type SqlExecutor } from "../database/postgres.ts";
import { tokenDigest } from "./crypto.ts";
import { cookiePolicy } from "./cookies.ts";

export const ACCESS_COOKIE = "mm_access";
export const REFRESH_COOKIE = "mm_refresh";
export const ADMIN_KEY_COOKIE = "mm_admin_key_verified";
export const ACCESS_TTL_SECONDS = 15 * 60;
const CONCURRENT_REUSE_GRACE_MS = 5000;

export type AccessTokenClaims = {
  sub: string;
  session_id: string;
  email: string;
  aal: "aal1" | "aal2";
  iat: number;
  exp: number;
};

export type AdminKeyTokenClaims = {
  uid: string;
  sid: string;
  purpose: "admin-key";
  exp: number;
};

export function sessionRefreshTtlSeconds(remember: boolean): number {
  return (remember ? 30 * 24 : 12) * 60 * 60;
}

export function authTokenSecret(): string {
  const configured =
    process.env.AUTH_JWT_SECRET?.trim() ||
    process.env.RATE_LIMIT_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.ADMIN_SECRET_KEY?.trim();
  const isProd = process.env.NODE_ENV === "production";
  if (isProd) {
    const prodSecret = process.env.AUTH_JWT_SECRET?.trim();
    if (!prodSecret || prodSecret.length < 32) {
      throw new Error("AUTH_JWT_SECRET (>= 32 chars) is required in production.");
    }
    return prodSecret;
  }
  return configured || "dev-only-insecure-auth-secret-change-in-production";
}

function encodeBase64UrlJson(value: object): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function signAccessToken(
  payload: Omit<AccessTokenClaims, "iat" | "exp">,
  ttlSeconds = ACCESS_TTL_SECONDS,
): string {
  const now = Math.floor(Date.now() / 1000);
  const claims: AccessTokenClaims = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const header = encodeBase64UrlJson({ alg: "HS256", typ: "JWT" });
  const body = encodeBase64UrlJson(claims);
  const sig = createHmac("sha256", authTokenSecret())
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyAccessToken(token: string | undefined | null): AccessTokenClaims | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = createHmac("sha256", authTokenSecret()).update(`${header}.${body}`).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const claims = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as Partial<AccessTokenClaims>;
    if (
      !claims.sub ||
      !/^[0-9a-f-]{36}$/i.test(claims.sub) ||
      !claims.session_id ||
      !/^[0-9a-f-]{36}$/i.test(claims.session_id) ||
      typeof claims.email !== "string" ||
      (claims.aal !== "aal1" && claims.aal !== "aal2") ||
      typeof claims.exp !== "number" ||
      claims.exp * 1000 <= Date.now()
    ) {
      return null;
    }
    return claims as AccessTokenClaims;
  } catch {
    return null;
  }
}

export function signAdminKeyToken(
  uid: string,
  sid: string,
  remember: boolean,
  ttlSeconds = sessionRefreshTtlSeconds(remember),
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = encodeBase64UrlJson({
    uid,
    sid,
    purpose: "admin-key",
    exp,
  } satisfies AdminKeyTokenClaims);
  const sig = createHmac("sha256", authTokenSecret())
    .update(`admin-key.${payload}`)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAdminKeyToken(
  token: string | undefined | null,
  expectedUid: string,
  expectedSid: string,
): boolean {
  if (!token || !expectedUid || !expectedSid) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expected = createHmac("sha256", authTokenSecret()).update(`admin-key.${payload}`).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
  try {
    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Partial<AdminKeyTokenClaims>;
    if (
      claims.purpose !== "admin-key" ||
      claims.uid !== expectedUid ||
      claims.sid !== expectedSid ||
      typeof claims.exp !== "number" ||
      !Number.isFinite(claims.exp) ||
      claims.exp * 1000 <= Date.now()
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function createUserSession(
  input: {
    userId: string;
    email: string;
    remember: boolean;
    aal?: "aal1" | "aal2";
  },
  executor: SqlExecutor = getPostgresPool(),
) {
  const sessionId = randomUUID();
  const familyId = randomUUID();
  const refreshToken = randomBytes(32).toString("base64url");
  const refreshHash = tokenDigest(refreshToken);
  const lifetimeMs = (input.remember ? 30 * 24 : 12) * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + lifetimeMs).toISOString();
  const aal = input.aal ?? "aal1";

  await executor.query(
    `INSERT INTO auth.sessions(id, user_id, created_at, not_after)
     VALUES ($1, $2, now(), $3)`,
    [sessionId, input.userId, expiresAt],
  );
  await executor.query(
    `INSERT INTO public.refresh_tokens(user_id, auth_session_id, token_hash, family_id, expires_at, aal)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [input.userId, sessionId, refreshHash, familyId, expiresAt, aal],
  );

  const accessToken = signAccessToken({
    sub: input.userId,
    session_id: sessionId,
    email: input.email,
    aal,
  });

  return { sessionId, accessToken, refreshToken, expiresAt, aal };
}

type RotatedSession = {
  userId: string;
  sessionId: string;
  email: string;
  aal: "aal1" | "aal2";
  accessToken: string;
  refreshToken: string | null;
};

async function runInTransaction<T>(
  executor: SqlExecutor | undefined,
  fn: (tx: SqlExecutor) => Promise<T>,
): Promise<T> {
  if (executor) {
    await executor.query("BEGIN");
    try {
      const result = await fn(executor);
      await executor.query("COMMIT");
      return result;
    } catch (error) {
      await executor.query("ROLLBACK").catch(() => {});
      throw error;
    }
  }
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  remember: boolean,
  executor?: SqlExecutor,
): Promise<RotatedSession | null> {
  const hash = tokenDigest(rawRefreshToken);
  return runInTransaction(executor, async (tx) => {
    const found = await tx.query<{
      id: string;
      user_id: string;
      auth_session_id: string;
      family_id: string;
      expires_at: string | Date;
      used_at: string | Date | null;
      revoked_at: string | Date | null;
      aal: "aal1" | "aal2";
    }>(
      `SELECT id, user_id, auth_session_id, family_id, expires_at, used_at, revoked_at, aal
       FROM public.refresh_tokens
       WHERE token_hash = $1
       FOR UPDATE`,
      [hash],
    );
    const row = found.rows[0];
    if (!row || row.revoked_at) return null;
    if (Date.parse(String(row.expires_at)) <= Date.now()) return null;

    const accountRes = await tx.query<{
      email: string | null;
      email_confirmed_at: string | Date | null;
      blocked: boolean;
      sessions_invalid_before: string | Date;
      session_created_at: string | Date;
      session_not_after: string | Date | null;
    }>(
      `SELECT u.email, u.email_confirmed_at, p.blocked, p.sessions_invalid_before,
              s.created_at AS session_created_at, s.not_after AS session_not_after
       FROM auth.users u
       JOIN public.profiles p ON p.id = u.id
       JOIN auth.sessions s ON s.id = $2 AND s.user_id = u.id
       WHERE u.id = $1`,
      [row.user_id, row.auth_session_id],
    );
    const acc = accountRes.rows[0];
    if (
      !acc ||
      !acc.email ||
      !acc.email_confirmed_at ||
      acc.blocked ||
      (acc.session_not_after && Date.parse(String(acc.session_not_after)) <= Date.now()) ||
      Date.parse(String(acc.session_created_at)) <= Date.parse(String(acc.sessions_invalid_before))
    ) {
      return null;
    }

    if (row.used_at) {
      const elapsedMs = Date.now() - Date.parse(String(row.used_at));
      if (elapsedMs <= CONCURRENT_REUSE_GRACE_MS) {
        // Concurrent request fired right as the access token expired: mint an access token without invalidating.
        const accessToken = signAccessToken({
          sub: row.user_id,
          session_id: row.auth_session_id,
          email: acc.email,
          aal: row.aal,
        });
        return {
          userId: row.user_id,
          sessionId: row.auth_session_id,
          email: acc.email,
          aal: row.aal,
          accessToken,
          refreshToken: null,
        };
      }
      // Outside grace window: possible replay/theft -> revoke entire session family.
      await tx.query(
        "UPDATE public.refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL",
        [row.family_id],
      );
      await tx.query(
        "UPDATE public.device_sessions SET revoked_at = now() WHERE auth_session_id = $1 AND revoked_at IS NULL",
        [row.auth_session_id],
      );
      await tx.query("UPDATE auth.sessions SET not_after = now() WHERE id = $1", [
        row.auth_session_id,
      ]);
      return null;
    }

    const nextRefresh = randomBytes(32).toString("base64url");
    const nextHash = tokenDigest(nextRefresh);
    const lifetimeMs = (remember ? 30 * 24 : 12) * 60 * 60 * 1000;
    const nextExpiresAt = new Date(Date.now() + lifetimeMs).toISOString();

    await tx.query(
      "UPDATE public.refresh_tokens SET used_at = now(), replaced_by_hash = $2 WHERE id = $1",
      [row.id, nextHash],
    );
    await tx.query(
      `INSERT INTO public.refresh_tokens(user_id, auth_session_id, token_hash, family_id, expires_at, aal)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [row.user_id, row.auth_session_id, nextHash, row.family_id, nextExpiresAt, row.aal],
    );

    const accessToken = signAccessToken({
      sub: row.user_id,
      session_id: row.auth_session_id,
      email: acc.email,
      aal: row.aal,
    });
    return {
      userId: row.user_id,
      sessionId: row.auth_session_id,
      email: acc.email,
      aal: row.aal,
      accessToken,
      refreshToken: nextRefresh,
    };
  });
}

export async function revokeRefreshSessions(
  userId: string,
  sessionId: string | null,
  all: boolean,
  executor: SqlExecutor = getPostgresPool(),
) {
  if (all) {
    await executor.query(
      "UPDATE public.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [userId],
    );
    await executor.query("UPDATE auth.sessions SET not_after = now() WHERE user_id = $1", [userId]);
  } else if (sessionId) {
    await executor.query(
      "UPDATE public.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND auth_session_id = $2 AND revoked_at IS NULL",
      [userId, sessionId],
    );
    await executor.query(
      "UPDATE auth.sessions SET not_after = now() WHERE user_id = $1 AND id = $2",
      [userId, sessionId],
    );
  }
}

export async function upgradeSessionAal(
  userId: string,
  sessionId: string,
  executor: SqlExecutor = getPostgresPool(),
) {
  await executor.query(
    "UPDATE public.refresh_tokens SET aal = 'aal2' WHERE user_id = $1 AND auth_session_id = $2 AND revoked_at IS NULL",
    [userId, sessionId],
  );
}

type CookieSetter = {
  set(name: string, value: string, options?: Record<string, unknown>): void;
  delete(name: string): void;
};

export function setAuthSessionCookies(
  store: CookieSetter,
  accessToken: string,
  refreshToken: string | null,
  remember: boolean,
) {
  try {
    store.set(ACCESS_COOKIE, accessToken, {
      ...cookiePolicy(remember),
      maxAge: ACCESS_TTL_SECONDS,
    });
    if (refreshToken) {
      store.set(REFRESH_COOKIE, refreshToken, cookiePolicy(remember));
    }
  } catch {
    /* Read-only Server Component render context; Route Handlers persist cookies */
  }
}

export function setAdminKeyVerifiedCookie(
  store: CookieSetter,
  userId: string,
  sessionId: string,
  remember: boolean,
) {
  try {
    store.set(
      ADMIN_KEY_COOKIE,
      signAdminKeyToken(userId, sessionId, remember),
      cookiePolicy(remember),
    );
  } catch {
    /* ignore in read-only contexts */
  }
}

export function clearAdminKeyVerifiedCookie(store: CookieSetter) {
  try {
    store.delete(ADMIN_KEY_COOKIE);
  } catch {
    /* ignore in read-only contexts */
  }
}

export function clearAuthSessionCookies(store: CookieSetter) {
  for (const name of [
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    "mm_recovery",
    "mm_remember",
    ADMIN_KEY_COOKIE,
    "mm_oauth_pkce",
    "mm_oauth_next",
    "mm_oauth_admin",
    "mm_mfa_pending",
  ]) {
    try {
      store.delete(name);
    } catch {
      /* ignore in read-only contexts */
    }
  }
}
