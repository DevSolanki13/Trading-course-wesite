import { validationParser } from "../auth/validation";
import "server-only";
import { z } from "zod";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import QRCode from "qrcode";
import { hashPassword, verifyPassword } from "../auth/password";
import { createPgAdminClient, getPostgresPool } from "../database/postgres";
import { requireEnv } from "../config/env";
import { configuredValue } from "../config/environment";
import { AuthError, appOrigin, body, failure, json, limit, sameOrigin } from "../auth/http";
import {
  identity,
  admitted,
  privileged,
  admission,
  destination,
  setRemember,
  audit,
  type Identity,
} from "../auth/session";
import { isPrivileged, safeNext } from "../auth/policy";
import { deliverAuthEmail } from "../auth/email";
import { openToken, sealToken, tokenDigest } from "../auth/crypto";
import { cookiePolicy } from "../auth/cookies";
import {
  ADMIN_KEY_COOKIE,
  authTokenSecret,
  clearAdminKeyVerifiedCookie,
  clearAuthSessionCookies,
  createUserSession,
  revokeRefreshSessions,
  setAdminKeyVerifiedCookie,
  setAuthSessionCookies,
  signAccessToken,
  upgradeSessionAal,
  verifyAdminKeyToken,
} from "../auth/standalone";
import { localDemoEnabled } from "../purchase/mode";
import { localAuthRequest } from "../local/http";

const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const password = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128)
  .regex(/[a-z]/, "Add a lowercase letter.")
  .regex(/[A-Z]/, "Add an uppercase letter.")
  .regex(/[0-9]/, "Add a number.");
const parse = validationParser({
  fallback: "Check the supplied information.",
  code: "VALIDATION_ERROR",
});
const genericEmail = {
  message:
    "If this address is eligible, an email will arrive shortly. Check your inbox and spam folder.",
};

// Constant bcrypt dummy hash (~2b$12) so unknown-email login checks take similar time.
const DUMMY_BCRYPT_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEe.5RbbA6IFo2BR0Wv.KFNAGC2Q5qRfK3G";

async function options(request?: Request) {
  const google =
    process.env.GOOGLE_OAUTH_CONFIGURED === "true" &&
    configuredValue(process.env.GOOGLE_CLIENT_ID) &&
    configuredValue(process.env.GOOGLE_CLIENT_SECRET);
  let canonicalOrigin: string | undefined;
  try {
    canonicalOrigin = appOrigin(request);
  } catch (error) {
    if (process.env.NODE_ENV === "production") throw error;
  }
  return {
    googleEnabled: google,
    ...(canonicalOrigin ? { appOrigin: canonicalOrigin } : {}),
  };
}

function timingSafeSecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const candidateDigest = createHash("sha256").update(candidate, "utf8").digest();
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(candidateDigest, expectedDigest);
}

export function isValidAdminSecretKey(
  providedKey: string,
  { requireStandaloneStrength = true } = {},
): boolean {
  if (!providedKey) return false;
  const configuredKey = process.env.ADMIN_SECRET_KEY;
  const isProd =
    process.env.NODE_ENV === "production" ||
    process.env.PROJECT_STAGE === "production" ||
    process.env.PROJECT_STAGE === "vps" ||
    process.env.VERCEL === "1" ||
    process.env.VERCEL_ENV === "production";
  const insecureSampleKeys = new Set([
    "indianxtrade-admin",
    "globalbulls-admin-2026",
    "globalbulls-admin",
    "admin",
  ]);

  if (isProd) {
    if (!configuredKey || insecureSampleKeys.has(configuredKey)) {
      throw new AuthError(
        503,
        "Admin secret key is not securely configured in production.",
        "INSECURE_CONFIGURATION",
      );
    }
    if (requireStandaloneStrength && configuredKey.length < 16) {
      throw new AuthError(
        403,
        "Sign in with your staff email and password to use this passkey.",
        "STAFF_CREDENTIALS_REQUIRED",
      );
    }
    return timingSafeSecretEqual(providedKey, configuredKey);
  }

  const expected = configuredKey || "indianxtrade-admin";
  return timingSafeSecretEqual(providedKey, expected);
}

async function getStoredAdminPasskeyHash(): Promise<string | null> {
  const pool = getPostgresPool();
  try {
    const res = await pool.query<{ passkey_hash: string }>(
      "SELECT passkey_hash FROM public.admin_passkey WHERE id = true LIMIT 1",
    );
    return res.rows[0]?.passkey_hash ?? null;
  } catch (error) {
    if ((error as { code?: string })?.code === "42P01") return null;
    throw error;
  }
}

export async function verifyAdminPasskey(
  providedKey: string,
  options?: Parameters<typeof isValidAdminSecretKey>[1],
): Promise<boolean> {
  if (!providedKey) return false;
  const storedHash = await getStoredAdminPasskeyHash();
  if (storedHash) {
    return verifyPassword(providedKey, storedHash);
  }
  return isValidAdminSecretKey(providedKey, options);
}

async function findPrimaryAdminAccount(): Promise<AuthAccountRow | null> {
  const pool = getPostgresPool();
  const res = await pool.query<AuthAccountRow>(
    `SELECT u.id, u.email, u.email_confirmed_at, u.raw_user_meta_data,
            c.password_hash, c.google_sub, c.totp_secret_encrypted, c.totp_enabled,
            p.role, p.full_name, p.phone, p.blocked
     FROM auth.users u
     JOIN public.profiles p ON p.id = u.id
     LEFT JOIN public.auth_credentials c ON c.user_id = u.id
     WHERE p.role = 'admin' AND p.blocked = false AND u.email_confirmed_at IS NOT NULL
     ORDER BY p.created_at ASC, u.id ASC
     LIMIT 1`,
  );
  return res.rows[0] ?? null;
}

type AuthAccountRow = {
  id: string;
  email: string;
  email_confirmed_at: string | Date | null;
  raw_user_meta_data: Record<string, unknown>;
  password_hash: string | null;
  google_sub: string | null;
  totp_secret_encrypted: string | null;
  totp_enabled: boolean | null;
  role: string;
  full_name: string | null;
  phone: string | null;
  blocked: boolean;
};

async function findAccountByEmail(emailAddress: string): Promise<AuthAccountRow | null> {
  const pool = getPostgresPool();
  const res = await pool.query<AuthAccountRow>(
    `SELECT u.id, u.email, u.email_confirmed_at, u.raw_user_meta_data,
            c.password_hash, c.google_sub, c.totp_secret_encrypted, c.totp_enabled,
            p.role, p.full_name, p.phone, p.blocked
     FROM auth.users u
     LEFT JOIN public.auth_credentials c ON c.user_id = u.id
     LEFT JOIN public.profiles p ON p.id = u.id
     WHERE lower(u.email) = $1
     LIMIT 1`,
    [emailAddress.toLowerCase()],
  );
  return res.rows[0] ?? null;
}

async function createStandaloneUser(input: {
  email: string;
  confirmed: boolean;
  fullName: string;
  passwordHash?: string | null;
  googleSub?: string | null;
  phone?: string | null;
}): Promise<string> {
  const pool = getPostgresPool();
  const client = await pool.connect();
  const userId = randomUUID();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data)
       VALUES ($1, $2, $3, $4)`,
      [
        userId,
        input.email.toLowerCase(),
        input.confirmed ? new Date().toISOString() : null,
        JSON.stringify({ full_name: input.fullName }),
      ],
    );
    await client.query(
      `INSERT INTO public.auth_credentials(user_id, password_hash, google_sub)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET
         password_hash = coalesce(EXCLUDED.password_hash, public.auth_credentials.password_hash),
         google_sub = coalesce(EXCLUDED.google_sub, public.auth_credentials.google_sub),
         updated_at = now()`,
      [userId, input.passwordHash ?? null, input.googleSub ?? null],
    );
    if (input.phone) {
      await client.query("UPDATE public.profiles SET phone = $2 WHERE id = $1", [
        userId,
        input.phone,
      ]);
    }
    await client.query("COMMIT");
    return userId;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function buildIdentityFromSession(
  userId: string,
  userEmail: string,
  sessionId: string,
  accessToken: string,
  aal: "aal1" | "aal2",
): Promise<Identity> {
  const admin = createPgAdminClient();
  const { data: profile, error } = await admin
    .from<Identity["profile"]>("profiles")
    .select("id,full_name,phone,role,blocked")
    .eq("id", userId)
    .single();
  if (error || !profile)
    throw new AuthError(503, "Account information is temporarily unavailable.");
  if (profile.blocked)
    throw new AuthError(403, "This account is unavailable. Contact support.", "ACCOUNT_BLOCKED");
  return {
    admin,
    user: { id: userId, email: userEmail, email_confirmed_at: new Date().toISOString() },
    profile,
    sessionId,
    aal,
    accessToken,
  };
}

export async function authRequest(request: Request) {
  if (localDemoEnabled()) return localAuthRequest(request);
  try {
    const action = new URL(request.url).pathname.replace(/^\/api\/auth\//, "");
    if (request.method !== "GET") sameOrigin(request);
    if (request.method === "GET") {
      if (action === "options") return json(await options(request));
      if (action === "callback") return oauthCallback(request);
      if (action === "status") {
        try {
          const context = await admitted();
          return json({ authenticated: true, role: context.profile.role });
        } catch {
          return json({ authenticated: false });
        }
      }
      if (action === "me") {
        const context = await admitted();
        const store = await cookies();
        const keyVerified = verifyAdminKeyToken(
          store.get(ADMIN_KEY_COOKIE)?.value,
          context.user.id,
          context.sessionId,
        );
        const effectiveAal =
          keyVerified && isPrivileged(context.profile.role) ? "aal2" : context.aal;
        return json({
          user: {
            id: context.user.id,
            name: context.profile.full_name,
            email: context.user.email,
            phone: context.profile.phone,
            role: context.profile.role,
            aal: effectiveAal,
          },
          sessionId: context.sessionId,
        });
      }
      if (action === "devices") {
        const context = await identity();
        const { data: allowed, error: guardError } = await context.admin.rpc(
          "auth_session_manageable",
          { p_user: context.user.id, p_session: context.sessionId },
        );
        if (guardError) throw new AuthError(503, "Session protection is unavailable.");
        if (!allowed)
          throw new AuthError(
            401,
            "This session has ended. Please sign in again.",
            "SESSION_REVOKED",
          );
        const { data, error } = await context.admin.rpc("auth_list_devices", {
          p_user: context.user.id,
        });
        if (error) throw new AuthError(503, "Devices could not be loaded.");
        return json({
          devices: (
            data as {
              id: string;
              device_name: string;
              last_active_at: string;
              expires_at: string;
              auth_session_id: string;
            }[]
          ).map((device) => ({
            id: device.id,
            name: device.device_name,
            lastActive: device.last_active_at,
            expiresAt: device.expires_at,
            current: device.auth_session_id === context.sessionId,
          })),
        });
      }
      if (action === "mfa") {
        const context = await admitted();
        if (!isPrivileged(context.profile.role))
          throw new AuthError(403, "Staff access is required.");
        const { data, error } = await context.admin
          .from<{ totp_enabled: boolean }>("auth_credentials")
          .select("totp_enabled")
          .eq("user_id", context.user.id)
          .maybeSingle();
        if (error) throw new AuthError(503, "Authenticator information is unavailable.");
        return json({
          aal: context.aal,
          factors: data?.totp_enabled ? [{ id: context.user.id, name: "Authenticator" }] : [],
        });
      }
      if (action === "admin-passkey") {
        await privileged(true);
        const storedHash = await getStoredAdminPasskeyHash();
        return json({ usingDatabasePasskey: Boolean(storedHash) });
      }
      return json({ error: "Not found" }, 404);
    }

    if (request.method === "PATCH" && action === "profile") {
      const context = await admitted();
      const input = parse(
        z
          .object({
            name: z.string().trim().min(1).max(80),
            phone: z
              .string()
              .trim()
              .max(25)
              .regex(/^[+\d ()-]*$/)
              .optional(),
          })
          .strict(),
        await body(request),
      );
      const { error } = await context.admin
        .from("profiles")
        .update({ full_name: input.name, phone: input.phone || null })
        .eq("id", context.user.id);
      if (error) throw new AuthError(503, "Profile could not be saved.");
      await audit(context, "profile_updated", context.user.id);
      return json({ message: "Profile updated." });
    }

    if (request.method === "DELETE" && action === "devices") {
      const context = await admitted();
      const input = parse(z.object({ deviceId: z.string().uuid() }).strict(), await body(request));
      const { error } = await context.admin.rpc("auth_revoke_devices", {
        p_user: context.user.id,
        p_current: context.sessionId,
        p_target: input.deviceId,
        p_all: false,
      });
      if (error) throw new AuthError(503, "Device could not be signed out.");
      return json({ message: "Device signed out." });
    }

    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    if (action === "admin-direct-login") {
      if (!(
        process.env.NODE_ENV !== "production" && process.env.ENABLE_AGENT_DIRECT_LOGIN === "true"
      )) {
        throw new AuthError(403, "Direct admin login is disabled.", "FEATURE_DISABLED");
      }
      const input = parse(
        z
          .object({
            secretKey: z.string().min(1),
            email: z.string().trim().email().optional(),
            remember: z.boolean().default(true),
          })
          .strict(),
        await body(request),
      );
      await limit(request, "admin-direct-login", "", 5, 900, { ipMax: 5 });
      if (!isValidAdminSecretKey(input.secretKey)) {
        throw new AuthError(401, "Invalid Admin Secret Key. Access denied.", "INVALID_SECRET_KEY");
      }

      const admin = createPgAdminClient();
      let targetEmail = input.email?.toLowerCase();

      if (!targetEmail) {
        try {
          const { data: staffList } = await admin.rpc("auth_list_staff");
          const adminMember = (staffList as { role: string; email?: string }[] | null)?.find(
            (s) => s.role === "admin",
          );
          if (adminMember?.email) {
            targetEmail = adminMember.email.toLowerCase();
          }
        } catch {}
      }

      if (!targetEmail) {
        targetEmail = process.env.PROVIDER_TEST_EMAIL?.trim().toLowerCase() || undefined;
      }
      if (!targetEmail) {
        throw new AuthError(
          403,
          "An existing confirmed administrator account is required.",
          "ADMIN_ACCOUNT_REQUIRED",
        );
      }

      const account = await findAccountByEmail(targetEmail);
      if (!account || !account.email_confirmed_at) {
        throw new AuthError(
          403,
          "An existing confirmed administrator account is required.",
          "ADMIN_ACCOUNT_REQUIRED",
        );
      }
      if (account.blocked) {
        throw new AuthError(
          403,
          "This account is unavailable. Contact support.",
          "ACCOUNT_BLOCKED",
        );
      }
      if (account.role !== "admin") {
        throw new AuthError(403, "Administrator access is required.", "FORBIDDEN");
      }

      await setRemember(input.remember);
      const session = await createUserSession({
        userId: account.id,
        email: account.email,
        remember: input.remember,
        aal: "aal2",
      });

      const store = await cookies();
      setAuthSessionCookies(store, session.accessToken, session.refreshToken, input.remember);
      setAdminKeyVerifiedCookie(store, account.id, session.sessionId, input.remember);

      const context = await buildIdentityFromSession(
        account.id,
        account.email,
        session.sessionId,
        session.accessToken,
        "aal2",
      );
      await admission(context, request);

      return json({
        redirect: "/admin",
        message: "Admin access granted. Entering workspace…",
      });
    }

    if (action === "admin-passkey-login") {
      const input = parse(
        z
          .object({
            secretKey: z.string().min(1).max(128),
            remember: z.boolean().default(false),
            next: z.string().optional(),
          })
          .strict(),
        await body(request),
      );
      await limit(request, "admin-key", "", 5, 900, { ipMax: 5 });

      const valid = await verifyAdminPasskey(input.secretKey);
      if (!valid) {
        throw new AuthError(401, "Invalid Admin Passkey. Access denied.", "INVALID_SECRET_KEY");
      }

      const account = await findPrimaryAdminAccount();
      if (!account || !account.email_confirmed_at || account.blocked || account.role !== "admin") {
        throw new AuthError(
          403,
          "An active confirmed administrator account is required.",
          "ADMIN_ACCOUNT_REQUIRED",
        );
      }

      await setRemember(input.remember);
      const session = await createUserSession({
        userId: account.id,
        email: account.email,
        remember: input.remember,
        aal: "aal2",
      });

      const store = await cookies();
      setAuthSessionCookies(store, session.accessToken, session.refreshToken, input.remember);
      setAdminKeyVerifiedCookie(store, account.id, session.sessionId, input.remember);

      const context = await buildIdentityFromSession(
        account.id,
        account.email,
        session.sessionId,
        session.accessToken,
        "aal2",
      );
      await admission(context, request);

      const nextPath = safeNext(input.next);
      return json({
        redirect: nextPath.startsWith("/admin") ? nextPath : "/admin",
        message: "Admin access granted. Entering workspace…",
      });
    }

    if (action === "change-admin-passkey") {
      const context = await privileged(true);
      const input = parse(
        z
          .object({
            currentPasskey: z.string().max(128).optional(),
            newPasskey: z
              .string()
              .min(8, "New passkey must be at least 8 characters.")
              .max(128, "New passkey must be at most 128 characters."),
          })
          .strict(),
        await body(request),
      );
      await limit(request, "admin-passkey-change", context.user.id, 5, 900, { ipMax: 10 });

      const currentValid = await verifyAdminPasskey(input.currentPasskey || "", {
        requireStandaloneStrength: false,
      });
      if (!currentValid) {
        throw new AuthError(401, "Current admin passkey is incorrect.", "INVALID_SECRET_KEY");
      }

      const nextHash = await hashPassword(input.newPasskey, 12);
      const pool = getPostgresPool();
      await pool.query(
        `INSERT INTO public.admin_passkey(id, passkey_hash, updated_at)
         VALUES (true, $1, now())
         ON CONFLICT (id) DO UPDATE
           SET passkey_hash = EXCLUDED.passkey_hash,
               updated_at = EXCLUDED.updated_at`,
        [nextHash],
      );
      await pool.query(
        `INSERT INTO public.audit_log(actor_id, action, target_type, target_id, details)
         VALUES ($1, 'admin_passkey_updated', 'security', $2, '{}'::jsonb)`,
        [context.user.id, context.user.id],
      );

      return json({
        ok: true,
        usingDatabasePasskey: true,
        message: "Admin login passkey updated.",
      });
    }

    if (action === "verify-admin-key") {
      const input = parse(z.object({ secretKey: z.string().min(1) }).strict(), await body(request));
      await limit(request, "admin-key", "", 5, 900, { ipMax: 5 });
      if (!(await verifyAdminPasskey(input.secretKey))) {
        throw new AuthError(401, "Invalid Admin Secret Key. Access denied.", "INVALID_SECRET_KEY");
      }
      return json({ valid: true, message: "Admin Secret Key verified." });
    }

    if (action === "login") {
      const input = parse(
        z
          .object({
            email,
            password: z.string().min(1).max(128),
            remember: z.boolean().default(false),
            next: z.string().optional(),
            admin: z.boolean().default(false),
            secretKey: z.string().optional(),
          })
          .strict(),
        await body(request),
      );
      await limit(request, "login", input.email, 10, 900, { ipMax: 60 });
      if (input.admin) {
        await limit(request, "admin-key", input.email, 5, 900, { ipMax: 5 });
        if (
          !(await verifyAdminPasskey(input.secretKey || "", { requireStandaloneStrength: false }))
        ) {
          throw new AuthError(
            401,
            "Invalid Admin Secret Key. Staff sign-in denied.",
            "INVALID_SECRET_KEY",
          );
        }
      }

      const account = await findAccountByEmail(input.email);
      const validPassword = await verifyPassword(
        input.password,
        account?.password_hash ?? DUMMY_BCRYPT_HASH,
      );
      if (!account || !account.password_hash || !validPassword || !account.email_confirmed_at) {
        throw new AuthError(
          401,
          "Email or password was not accepted. Verify your email or try again.",
          "INVALID_CREDENTIALS",
        );
      }
      if (account.blocked) {
        throw new AuthError(
          403,
          "This account is unavailable. Contact support.",
          "ACCOUNT_BLOCKED",
        );
      }
      if (!input.admin && isPrivileged(account.role)) {
        throw new AuthError(
          403,
          "Administrator and staff accounts must sign in through the Admin Portal at /admin/login.",
          "ADMIN_LOGIN_REQUIRED",
        );
      }
      if (input.admin && !isPrivileged(account.role)) {
        throw new AuthError(403, "Administrator or support access is required.", "FORBIDDEN");
      }

      await setRemember(input.remember);
      const session = await createUserSession({
        userId: account.id,
        email: account.email,
        remember: input.remember,
        aal: input.admin ? "aal2" : "aal1",
      });

      const store = await cookies();
      setAuthSessionCookies(store, session.accessToken, session.refreshToken, input.remember);
      if (input.admin) {
        setAdminKeyVerifiedCookie(store, account.id, session.sessionId, input.remember);
      } else {
        clearAdminKeyVerifiedCookie(store);
      }

      const context = await buildIdentityFromSession(
        account.id,
        account.email,
        session.sessionId,
        session.accessToken,
        session.aal,
      );
      const state = await admission(context, request);
      return json({
        redirect: destination(state, input.next ?? (input.admin ? "/admin" : undefined), context),
      });
    }

    if (action === "signup") {
      const input = parse(
        z
          .object({
            name: z.string().trim().min(1).max(80),
            email,
            password,
            phone: z
              .string()
              .max(25)
              .regex(/^[+\d ()-]*$/)
              .optional(),
            next: z.string().optional(),
          })
          .strict(),
        await body(request),
      );
      await limit(request, "signup", input.email, 3, 3600, { ipMax: 20 });

      const passwordHash = await hashPassword(input.password, 12);
      const existing = await findAccountByEmail(input.email);
      let userId: string | null = null;
      if (!existing) {
        userId = await createStandaloneUser({
          email: input.email,
          confirmed: false,
          fullName: input.name,
          passwordHash,
          phone: input.phone || null,
        });
      } else if (!existing.email_confirmed_at) {
        await getPostgresPool().query(
          `INSERT INTO public.auth_credentials(user_id, password_hash)
           VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()`,
          [existing.id, passwordHash],
        );
        userId = existing.id;
      }

      if (userId) {
        try {
          await deliverAuthEmail({
            userId,
            email: input.email,
            providerHash: tokenDigest(`${userId}:${randomUUID()}`),
            purpose: "signup",
            next: input.next,
          });
        } catch {
          /* Keep identical public responses for existing and new addresses. */
        }
      }
      return json(genericEmail, 202);
    }

    if (action === "forgot-password") {
      const input = parse(z.object({ email }).strict(), await body(request));
      await limit(request, "reset", input.email, 3, 3600, { ipMax: 20 });

      const existing = await findAccountByEmail(input.email);
      if (existing && !existing.blocked) {
        try {
          await deliverAuthEmail({
            userId: existing.id,
            email: existing.email,
            providerHash: tokenDigest(`${existing.id}:${randomUUID()}`),
            purpose: "recovery",
          });
        } catch {
          /* Generic response prevents address enumeration. */
        }
      }
      return json(genericEmail, 202);
    }

    if (action === "confirm") {
      const input = parse(
        z
          .object({
            token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
            remember: z.boolean().default(false),
          })
          .strict(),
        await body(request),
      );
      await limit(request, "confirm", "", 30);
      const admin = createPgAdminClient();
      const { data: actionRow, error } = await admin
        .from<{
          user_id: string;
          token_ciphertext: string;
          purpose: "signup" | "recovery" | "invite";
          next_path: string;
        }>("auth_email_actions")
        .update({ consumed_at: new Date().toISOString() })
        .eq("nonce_hash", tokenDigest(input.token))
        .is("consumed_at", null)
        .gt("expires_at", new Date().toISOString())
        .select("user_id,token_ciphertext,purpose,next_path")
        .maybeSingle();
      if (error) throw new AuthError(503, "Email confirmation is temporarily unavailable.");
      if (!actionRow)
        throw new AuthError(
          400,
          "This link expired or has already been used. Request a new email.",
          "LINK_EXPIRED",
        );

      try {
        openToken(actionRow.token_ciphertext, authTokenSecret());
      } catch {
        throw new AuthError(
          400,
          "This link could not be verified. Request a new email.",
          "LINK_EXPIRED",
        );
      }

      const pool = getPostgresPool();
      const confirmedUser = await pool.query<{ email: string }>(
        `UPDATE auth.users
         SET email_confirmed_at = coalesce(email_confirmed_at, now())
         WHERE id = $1
         RETURNING email`,
        [actionRow.user_id],
      );
      const userEmail = confirmedUser.rows[0]?.email;
      if (!userEmail) {
        throw new AuthError(400, "Account not found.", "LINK_EXPIRED");
      }

      await setRemember(input.remember);
      const session = await createUserSession({
        userId: actionRow.user_id,
        email: userEmail,
        remember: input.remember,
        aal: "aal1",
      });
      const store = await cookies();
      setAuthSessionCookies(store, session.accessToken, session.refreshToken, input.remember);
      clearAdminKeyVerifiedCookie(store);

      const context = await buildIdentityFromSession(
        actionRow.user_id,
        userEmail,
        session.sessionId,
        session.accessToken,
        "aal1",
      );

      if (actionRow.purpose === "recovery" || actionRow.purpose === "invite") {
        const grant = randomBytes(32).toString("base64url");
        const { error: grantError } = await admin.from("auth_recovery_grants").insert({
          nonce_hash: tokenDigest(grant),
          user_id: context.user.id,
          session_id: context.sessionId,
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        });
        if (grantError) throw new AuthError(503, "Password setup could not be started.");
        store.set("mm_recovery", grant, { ...cookiePolicy(), maxAge: 600 });
        return json({
          redirect: `/reset-password${actionRow.purpose === "invite" ? "?mode=invite" : ""}`,
        });
      }
      const state = await admission(context, request);
      return json({ redirect: destination(state, actionRow.next_path, context) });
    }

    if (action === "google") {
      const input = parse(
        z
          .object({
            next: z.string().optional(),
            remember: z.boolean().default(false),
            admin: z.boolean().default(false),
          })
          .strict(),
        await body(request),
      );
      await limit(request, "oauth", "", 30);
      if (!(await options(request)).googleEnabled)
        throw new AuthError(
          503,
          "Google sign-in is not available yet. Use email and password.",
          "GOOGLE_UNAVAILABLE",
        );
      await setRemember(input.remember);
      const store = await cookies();
      const state = randomBytes(24).toString("base64url");
      const verifier = randomBytes(32).toString("base64url");
      const challenge = createHash("sha256").update(verifier).digest("base64url");

      store.set(
        "mm_oauth_pkce",
        sealToken(JSON.stringify({ state, verifier }), authTokenSecret()),
        { ...cookiePolicy(), maxAge: 600 },
      );
      store.set(
        "mm_oauth_next",
        safeNext(input.next, input.admin ? "/admin" : "/dashboard?view=explore"),
        { ...cookiePolicy(), maxAge: 600 },
      );
      store.set("mm_oauth_admin", input.admin ? "1" : "0", { ...cookiePolicy(), maxAge: 600 });

      const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.searchParams.set("client_id", requireEnv("GOOGLE_CLIENT_ID"));
      authUrl.searchParams.set("redirect_uri", `${appOrigin(request)}/auth/callback`);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", "openid email profile");
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("code_challenge", challenge);
      authUrl.searchParams.set("code_challenge_method", "S256");
      authUrl.searchParams.set("prompt", "select_account");

      return json({ url: authUrl.toString() });
    }

    if (action === "admit") {
      const input = parse(
        z
          .object({ replace: z.string().uuid().nullable().optional(), next: z.string().optional() })
          .strict(),
        await body(request),
      );
      await limit(request, "admission", "", 30);
      const context = await identity();
      const state = await admission(context, request, input.replace ?? null);
      return json({
        redirect: destination(state, input.next, context),
        admitted: state === "admitted",
      });
    }

    if (action === "logout" || action === "logout-all") {
      let context: Identity | undefined;
      if (action === "logout-all") context = await admitted();
      else
        try {
          context = await identity();
        } catch (error) {
          if (error instanceof AuthError && error.status === 503) throw error;
        }
      if (context) {
        const { error } = await context.admin.rpc("auth_revoke_devices", {
          p_user: context.user.id,
          p_current: context.sessionId,
          p_target: null,
          p_all: action === "logout-all",
        });
        if (error) throw new AuthError(503, "Sign-out protection is unavailable. Please retry.");
        await revokeRefreshSessions(context.user.id, context.sessionId, action === "logout-all");
      }
      clearAuthSessionCookies(await cookies());
      return json({ redirect: "/login", message: "Signed out." });
    }

    if (action === "password") {
      const input = parse(
        z.object({ password, currentPassword: z.string().max(128).optional() }).strict(),
        await body(request),
      );
      await limit(request, "password-change", "", 10);
      const store = await cookies();
      const recovery = store.get("mm_recovery")?.value;
      const context = recovery ? await identity() : await admitted();

      if (recovery) {
        const grantHash = tokenDigest(recovery);
        const { data, error } = await context.admin.rpc("auth_claim_recovery", {
          p_hash: grantHash,
          p_user: context.user.id,
          p_session: context.sessionId,
        });
        if (error || !data)
          throw new AuthError(
            403,
            "Your password-reset session expired. Request a new link.",
            "RECOVERY_EXPIRED",
          );
      } else {
        if (!input.currentPassword) throw new AuthError(400, "Enter your current password.");
        const cred = await context.admin
          .from<{ password_hash: string | null }>("auth_credentials")
          .select("password_hash")
          .eq("user_id", context.user.id)
          .maybeSingle();
        const ok = await verifyPassword(
          input.currentPassword,
          cred.data?.password_hash ?? DUMMY_BCRYPT_HASH,
        );
        if (!cred.data?.password_hash || !ok) {
          throw new AuthError(400, "Your current password was not accepted.");
        }
      }

      const nextHash = await hashPassword(input.password, 12);
      const { error: saveError } = await context.admin.from("auth_credentials").upsert(
        {
          user_id: context.user.id,
          password_hash: nextHash,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
      if (saveError)
        throw new AuthError(
          400,
          "The new password could not be saved. Use a different strong password.",
        );

      const { error: revokeError } = await context.admin.rpc("auth_revoke_devices", {
        p_user: context.user.id,
        p_current: context.sessionId,
        p_target: null,
        p_all: true,
      });
      if (revokeError)
        throw new AuthError(
          503,
          "Password changed, but session cleanup needs a retry. Sign out and contact support.",
        );

      await revokeRefreshSessions(context.user.id, context.sessionId, true);
      clearAuthSessionCookies(store);
      return json({
        redirect: "/login?message=password-updated",
        message: "Password updated. Sign in again on your devices.",
      });
    }

    if (action === "mfa/enroll" || action === "mfa/verify") {
      const context = await admitted();
      if (!isPrivileged(context.profile.role))
        throw new AuthError(403, "Staff access is required.");
      await limit(request, "mfa", context.user.id, 10, 900, { ipMax: 30 });

      if (action === "mfa/enroll") {
        const { data: cred, error } = await context.admin
          .from<{ totp_enabled: boolean }>("auth_credentials")
          .select("totp_enabled")
          .eq("user_id", context.user.id)
          .maybeSingle();
        if (error) throw new AuthError(503, "Authenticator setup is unavailable.");
        if (cred?.totp_enabled)
          throw new AuthError(400, "Use your existing authenticator to verify this session.");

        const secret = new Secret({ size: 20 });
        const totp = new TOTP({
          issuer: "indianXtrade",
          label: context.user.email || "Staff",
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          secret,
        });
        const qrCode = await QRCode.toDataURL(totp.toString());
        const encrypted = sealToken(secret.base32, authTokenSecret());

        const { error: saveError } = await context.admin.from("auth_credentials").upsert(
          {
            user_id: context.user.id,
            totp_secret_encrypted: encrypted,
            totp_enabled: false,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        );
        if (saveError) throw new AuthError(503, "Authenticator setup could not be started.");
        return json({ factorId: context.user.id, qrCode, secret: secret.base32 });
      }

      const input = parse(
        z
          .object({
            factorId: z.string().uuid(),
            code: z.string().regex(/^\d{6}$/, "Enter a six-digit code."),
          })
          .strict(),
        await body(request),
      );
      if (input.factorId !== context.user.id) {
        throw new AuthError(400, "Invalid authenticator factor.");
      }

      const { data: cred, error: credError } = await context.admin
        .from<{ totp_secret_encrypted: string | null; totp_enabled: boolean }>("auth_credentials")
        .select("totp_secret_encrypted,totp_enabled")
        .eq("user_id", context.user.id)
        .maybeSingle();
      if (credError || !cred?.totp_secret_encrypted) {
        throw new AuthError(400, "Set up an authenticator first.");
      }

      let base32Secret: string;
      try {
        base32Secret = openToken(cred.totp_secret_encrypted, authTokenSecret());
      } catch {
        throw new AuthError(503, "Authenticator secret could not be verified.");
      }
      const totp = new TOTP({
        issuer: "indianXtrade",
        label: context.user.email || "Staff",
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        secret: Secret.fromBase32(base32Secret),
      });
      const delta = totp.validate({ token: input.code, window: 1 });
      if (delta === null) {
        throw new AuthError(
          400,
          "That code was not accepted. Try the current code in your authenticator.",
        );
      }

      if (!cred.totp_enabled) {
        await context.admin
          .from("auth_credentials")
          .update({ totp_enabled: true, updated_at: new Date().toISOString() })
          .eq("user_id", context.user.id);
      }

      await upgradeSessionAal(context.user.id, context.sessionId);
      const store = await cookies();
      const remember = store.get("mm_remember")?.value === "1";
      const upgradedJwt = signAccessToken({
        sub: context.user.id,
        session_id: context.sessionId,
        email: context.user.email ?? "",
        aal: "aal2",
      });
      setAuthSessionCookies(store, upgradedJwt, null, remember);
      await audit(context, "mfa_verified", context.user.id);
      return json({ message: "Authenticator verified.", redirect: "/admin" });
    }

    return json({ error: "Not found" }, 404);
  } catch (error) {
    return failure(error);
  }
}

export async function oauthCallback(request: Request) {
  const store = await cookies();
  const next = safeNext(store.get("mm_oauth_next")?.value);
  const adminLogin = store.get("mm_oauth_admin")?.value === "1";
  const remember = store.get("mm_remember")?.value === "1";
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    const stateParam = url.searchParams.get("state");
    const errorParam = url.searchParams.get("error");
    const errorDescription = url.searchParams.get("error_description");
    if (errorParam || errorDescription) {
      console.error("OAuth provider returned error:", errorParam, errorDescription);
      throw new AuthError(400, errorDescription || "Sign-in was cancelled or denied.");
    }
    if (!code || !stateParam) throw new AuthError(400, "Missing callback.");

    const sealedPkce = store.get("mm_oauth_pkce")?.value;
    if (!sealedPkce) throw new AuthError(400, "Sign-in session expired.");
    const pkce = JSON.parse(openToken(sealedPkce, authTokenSecret())) as {
      state: string;
      verifier: string;
    };
    const expectedState = Buffer.from(pkce.state);
    const actualState = Buffer.from(stateParam);
    if (
      expectedState.length !== actualState.length ||
      !timingSafeEqual(expectedState, actualState)
    ) {
      throw new AuthError(400, "OAuth state mismatch.");
    }

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: requireEnv("GOOGLE_CLIENT_ID"),
        client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
        redirect_uri: `${appOrigin(request)}/auth/callback`,
        grant_type: "authorization_code",
        code_verifier: pkce.verifier,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!tokenResponse.ok) throw new AuthError(400, "Sign-in callback could not be verified.");
    const tokens = (await tokenResponse.json()) as { access_token?: string };
    if (!tokens.access_token) throw new AuthError(400, "Missing provider token.");

    const userInfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!userInfoRes.ok) throw new AuthError(400, "Google profile could not be loaded.");
    const profileData = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (!profileData.sub || !profileData.email || profileData.email_verified !== true) {
      throw new AuthError(400, "Verified Google email address is required.");
    }

    const googleEmail = profileData.email.toLowerCase();
    const pool = getPostgresPool();
    const bySub = await pool.query<{ user_id: string; email: string }>(
      `SELECT c.user_id, u.email
       FROM public.auth_credentials c
       JOIN auth.users u ON u.id = c.user_id
       WHERE c.google_sub = $1
       LIMIT 1`,
      [profileData.sub],
    );

    let userId = bySub.rows[0]?.user_id;
    let userEmail = bySub.rows[0]?.email?.toLowerCase() ?? googleEmail;

    if (!userId) {
      const byEmail = await findAccountByEmail(googleEmail);
      if (byEmail) {
        userId = byEmail.id;
        userEmail = byEmail.email.toLowerCase();
        await pool.query(
          `UPDATE auth.users SET email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = $1`,
          [userId],
        );
        await pool.query(
          `INSERT INTO public.auth_credentials(user_id, google_sub)
           VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET google_sub = EXCLUDED.google_sub, updated_at = now()`,
          [userId, profileData.sub],
        );
      } else {
        userId = await createStandaloneUser({
          email: googleEmail,
          confirmed: true,
          fullName: profileData.name?.trim() || "Learner",
          googleSub: profileData.sub,
        });
      }
    }

    const admin = createPgAdminClient();
    const { data: profile } = await admin
      .from<Identity["profile"]>("profiles")
      .select("id,full_name,phone,role,blocked")
      .eq("id", userId)
      .single();
    if (!profile || profile.blocked) {
      throw new AuthError(403, "This account is unavailable. Contact support.", "ACCOUNT_BLOCKED");
    }
    if (adminLogin && !isPrivileged(profile.role)) {
      throw new AuthError(403, "Staff access required.");
    }

    const session = await createUserSession({
      userId,
      email: userEmail,
      remember,
      aal: "aal1",
    });
    setAuthSessionCookies(store, session.accessToken, session.refreshToken, remember);
    clearAdminKeyVerifiedCookie(store);

    const context: Identity = {
      admin,
      user: { id: userId, email: userEmail, email_confirmed_at: new Date().toISOString() },
      profile,
      sessionId: session.sessionId,
      aal: "aal1",
      accessToken: session.accessToken,
    };

    const state = await admission(context, request);
    store.delete("mm_oauth_pkce");
    store.delete("mm_oauth_next");
    store.delete("mm_oauth_admin");
    return NextResponse.redirect(
      new URL(destination(state, next, context), appOrigin(request)),
      303,
    );
  } catch (error) {
    console.error("OAuth callback error:", error);
    store.delete("mm_oauth_pkce");
    return NextResponse.redirect(new URL("/login?error=oauth", appOrigin(request)), 303);
  }
}

export async function adminStaffRequest(request: Request) {
  try {
    if (request.method !== "GET") sameOrigin(request);
    const context = await privileged(true);
    if (request.method === "GET") {
      const { data, error } = await context.admin.rpc("auth_list_staff");
      if (error) throw new AuthError(503, "Staff accounts could not be loaded.");
      return json({ staff: data });
    }
    await limit(request, "staff-management", context.user.id, 10, 3600);
    if (request.method === "POST") {
      const input = parse(
        z
          .object({
            email,
            name: z.string().trim().min(1).max(80),
            role: z.enum(["admin", "support"]).default("admin"),
          })
          .strict(),
        await body(request),
      );
      const existing = await findAccountByEmail(input.email);
      if (existing) {
        const { error: promoteError } = await context.admin
          .from("profiles")
          .update({ role: input.role, full_name: input.name || undefined })
          .eq("id", existing.id);
        if (promoteError) throw new AuthError(503, "Could not grant staff role to existing user.");

        await audit(context, "staff_promoted", existing.id);
        return json(
          {
            message: `${input.role === "admin" ? "Admin" : "Support"} access granted to ${input.email}.`,
          },
          200,
        );
      }

      const invitedUserId = await createStandaloneUser({
        email: input.email,
        confirmed: false,
        fullName: input.name,
      });
      const { error: roleError } = await context.admin
        .from("profiles")
        .update({ role: input.role, full_name: input.name })
        .eq("id", invitedUserId)
        .eq("role", "student");
      if (roleError) throw new AuthError(503, "Staff role could not be assigned.");

      await deliverAuthEmail({
        userId: invitedUserId,
        email: input.email,
        providerHash: tokenDigest(`${invitedUserId}:${randomUUID()}`),
        purpose: "invite",
      });
      await audit(context, "staff_invited", invitedUserId);
      return json(
        {
          message: `${input.role === "admin" ? "Admin" : "Support"} invitation email sent to ${input.email}.`,
        },
        201,
      );
    }
    if (request.method === "DELETE") {
      const input = parse(z.object({ userId: z.string().uuid() }).strict(), await body(request));
      if (input.userId === context.user.id)
        throw new AuthError(400, "You cannot remove your own access.");
      const { data, error } = await context.admin
        .from<{ id: string }>("profiles")
        .update({ role: "student" })
        .eq("id", input.userId)
        .in("role", ["support", "admin"])
        .select("id")
        .maybeSingle();
      if (error || !data) throw new AuthError(400, "Staff account not found.");
      const { error: revokeError } = await context.admin.rpc("auth_revoke_devices", {
        p_user: input.userId,
        p_current: context.sessionId,
        p_target: null,
        p_all: true,
      });
      if (revokeError)
        throw new AuthError(
          503,
          "Staff access was removed, but ending all account sessions failed. Retry the session revocation from the operator console.",
        );
      await revokeRefreshSessions(input.userId, null, true);
      await audit(context, "staff_access_removed", input.userId);
      return json({ message: "Staff access removed; user reverted to student." });
    }
    return json({ error: "Method not allowed" }, 405);
  } catch (error) {
    return failure(error);
  }
}
