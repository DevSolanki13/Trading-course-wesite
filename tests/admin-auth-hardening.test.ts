import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { register } from "node:module";
import bcrypt from "bcryptjs";
import { PGlite } from "@electric-sql/pglite";
// @ts-expect-error ESM helper without declaration file
import { bootstrapStandalonePostgres } from "../backend/database/standalone-bootstrap.mjs";

const loaderSource = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { shortCircuit: true, url: "test-mock://server-only" };
  }
  if (specifier === "next/headers") {
    return { shortCircuit: true, url: "test-mock://next-headers" };
  }
  if (specifier === "next/server") {
    return { shortCircuit: true, url: "test-mock://next-server" };
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\\.[a-z0-9]+$/i.test(specifier) &&
    context.parentURL?.startsWith("file://")
  ) {
    const base = new URL(specifier, context.parentURL);
    for (const ext of [".ts", ".tsx", ".mjs", ".js"]) {
      const candidate = new URL(base.href + ext);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === "test-mock://server-only") {
    return { shortCircuit: true, format: "module", source: "export {};" };
  }
  if (url === "test-mock://next-headers") {
    return {
      shortCircuit: true,
      format: "module",
      source: \`
        const JAR_KEY = Symbol.for("test.cookie-jar");
        function getJar() {
          if (!globalThis[JAR_KEY]) globalThis[JAR_KEY] = new Map();
          return globalThis[JAR_KEY];
        }
        export async function cookies() {
          const jar = getJar();
          return {
            get: (name) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
            getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
            has: (name) => jar.has(name),
            set: (name, value) => { jar.set(name, value); },
            delete: (name) => { jar.delete(name); },
          };
        }
      \`,
    };
  }
  if (url === "test-mock://next-server") {
    return {
      shortCircuit: true,
      format: "module",
      source: \`
        export class NextResponse extends Response {
          static redirect(url, status = 307) {
            return new Response(null, { status, headers: { Location: String(url) } });
          }
        }
      \`,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`, import.meta.url);

const JAR_KEY = Symbol.for("test.cookie-jar");
const POOL_KEY = Symbol.for("academy.pg-pool");

function getCookieJar(): Map<string, string> {
  const holder = globalThis as typeof globalThis & { [JAR_KEY]?: Map<string, string> };
  if (!holder[JAR_KEY]) holder[JAR_KEY] = new Map();
  return holder[JAR_KEY]!;
}

let pglite: PGlite;
const prevEnv = { ...process.env };

let authRequest: typeof import("../backend/handlers/auth.ts").authRequest;
let isValidAdminSecretKey: typeof import("../backend/handlers/auth.ts").isValidAdminSecretKey;
let privileged: typeof import("../backend/auth/session.ts").privileged;
let AuthError: typeof import("../backend/auth/http.ts").AuthError;
let ADMIN_KEY_COOKIE: typeof import("../backend/auth/standalone.ts").ADMIN_KEY_COOKIE;
let createUserSession: typeof import("../backend/auth/standalone.ts").createUserSession;
let setAuthSessionCookies: typeof import("../backend/auth/standalone.ts").setAuthSessionCookies;
let signAdminKeyToken: typeof import("../backend/auth/standalone.ts").signAdminKeyToken;
let verifyAdminKeyToken: typeof import("../backend/auth/standalone.ts").verifyAdminKeyToken;

const STRONG_ADMIN_KEY = "prod-admin-secret-key-at-least-32-chars-long";
const STRONG_JWT_SECRET = "prod-jwt-secret-key-at-least-32-characters-long";

function jsonPost(path: string, payload: unknown, ip = "203.0.113.10") {
  return new Request(`http://localhost:3000/api/auth/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
      "x-real-ip": ip,
    },
    body: JSON.stringify(payload),
  });
}

function getReq(path: string) {
  return new Request(`http://localhost:3000/api/auth/${path}`, {
    method: "GET",
    headers: {
      Origin: "http://localhost:3000",
    },
  });
}

async function createConfirmedUser(input: {
  email: string;
  password: string;
  role: "admin" | "support" | "student";
  fullName?: string;
}) {
  const id = randomUUID();
  const passwordHash = await bcrypt.hash(input.password, 4);
  await pglite.query(
    `INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data)
     VALUES ($1, $2, now(), $3)`,
    [id, input.email.toLowerCase(), JSON.stringify({ full_name: input.fullName ?? "Test User" })],
  );
  await pglite.query(`UPDATE public.profiles SET role = $2, full_name = $3 WHERE id = $1`, [
    id,
    input.role,
    input.fullName ?? "Test User",
  ]);
  await pglite.query(
    `INSERT INTO public.auth_credentials(user_id, password_hash) VALUES ($1, $2)`,
    [id, passwordHash],
  );
  return id;
}

before(async () => {
  pglite = new PGlite();
  await bootstrapStandalonePostgres(pglite);
  for (const name of readdirSync("backend/database/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    await pglite.exec(readFileSync(`backend/database/migrations/${name}`, "utf8"));
  }

  const poolAdapter = {
    query: (text: string, values?: unknown[]) => pglite.query(text, values),
    connect: async () => ({
      query: (text: string, values?: unknown[]) => pglite.query(text, values),
      release: () => {},
    }),
  };
  (globalThis as typeof globalThis & { [POOL_KEY]?: unknown })[POOL_KEY] = poolAdapter;

  const authHandlers = await import("../backend/handlers/auth.ts");
  const sessionMod = await import("../backend/auth/session.ts");
  const httpMod = await import("../backend/auth/http.ts");
  const standaloneMod = await import("../backend/auth/standalone.ts");

  authRequest = authHandlers.authRequest;
  isValidAdminSecretKey = authHandlers.isValidAdminSecretKey;
  privileged = sessionMod.privileged;
  AuthError = httpMod.AuthError;
  ADMIN_KEY_COOKIE = standaloneMod.ADMIN_KEY_COOKIE;
  createUserSession = standaloneMod.createUserSession;
  setAuthSessionCookies = standaloneMod.setAuthSessionCookies;
  signAdminKeyToken = standaloneMod.signAdminKeyToken;
  verifyAdminKeyToken = standaloneMod.verifyAdminKeyToken;
});

after(async () => {
  await pglite?.close();
  process.env = prevEnv;
});

beforeEach(async () => {
  getCookieJar().clear();
  await pglite.exec(
    "TRUNCATE TABLE public.admin_passkey, public.auth_rate_limits, public.audit_log, public.device_sessions, public.refresh_tokens, auth.sessions, public.auth_credentials, public.profiles, auth.users CASCADE",
  );
  process.env = {
    ...prevEnv,
    NODE_ENV: "test",
    LOCAL_DEMO: "false",
    DB_MODE: "postgres",
    PROJECT_STAGE: "vps",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    AUTH_JWT_SECRET: STRONG_JWT_SECRET,
    RATE_LIMIT_SECRET: STRONG_JWT_SECRET,
    ADMIN_SECRET_KEY: STRONG_ADMIN_KEY,
    TRUSTED_PROXY: "true",
  };
  delete process.env.ENABLE_AGENT_DIRECT_LOGIN;
  delete process.env.PROVIDER_TEST_EMAIL;
});

test("constant-time length-mismatch secretKey returns 401 without RangeError", async () => {
  assert.equal(isValidAdminSecretKey(""), false);
  assert.equal(isValidAdminSecretKey("short"), false);
  assert.equal(isValidAdminSecretKey("x".repeat(250)), false);
  assert.equal(isValidAdminSecretKey(STRONG_ADMIN_KEY), true);

  for (const candidate of ["a", "short-key", "z".repeat(256)]) {
    const res = await authRequest(
      jsonPost("verify-admin-key", { secretKey: candidate }, "203.0.113.11"),
    );
    assert.equal(res.status, 401);
    const body = (await res.json()) as { code?: string };
    assert.equal(body.code, "INVALID_SECRET_KEY");
  }

  const email = `admin-${randomUUID()}@example.test`;
  await createConfirmedUser({ email, password: "StrongPassword123", role: "admin" });
  const loginRes = await authRequest(
    jsonPost(
      "login",
      { email, password: "StrongPassword123", admin: true, secretKey: "x".repeat(120) },
      "203.0.113.12",
    ),
  );
  assert.equal(loginRes.status, 401);
  assert.equal(((await loginRes.json()) as { code?: string }).code, "INVALID_SECRET_KEY");
});

test("6th wrong verify-admin-key attempt returns 429 RATE_LIMITED before key validation", async () => {
  const ip = "203.0.113.20";
  for (let i = 0; i < 5; i++) {
    const res = await authRequest(
      jsonPost("verify-admin-key", { secretKey: `wrong-attempt-${i}` }, ip),
    );
    assert.equal(res.status, 401);
  }

  // Even the valid key on the 6th attempt is blocked by rate limiting before key verification.
  const sixth = await authRequest(
    jsonPost("verify-admin-key", { secretKey: STRONG_ADMIN_KEY }, ip),
  );
  assert.equal(sixth.status, 429);
  assert.equal(((await sixth.json()) as { code?: string }).code, "RATE_LIMITED");
});

test("admin login throttles secretKey attempts after 5 failures before checking secret or password", async () => {
  const ip = "203.0.113.21";
  const email = `staff-${randomUUID()}@example.test`;
  await createConfirmedUser({ email, password: "StrongPassword123", role: "admin" });

  for (let i = 0; i < 5; i++) {
    const res = await authRequest(
      jsonPost(
        "login",
        {
          email: `probe-${i}@example.test`,
          password: "WrongPassword123",
          admin: true,
          secretKey: `wrong-${i}`,
        },
        ip,
      ),
    );
    assert.equal(res.status, 401);
  }

  const sixth = await authRequest(
    jsonPost(
      "login",
      {
        email,
        password: "StrongPassword123",
        admin: true,
        secretKey: STRONG_ADMIN_KEY,
      },
      ip,
    ),
  );
  assert.equal(sixth.status, 429);
  assert.equal(((await sixth.json()) as { code?: string }).code, "RATE_LIMITED");
});

test("forged static mm_admin_key_verified=1 or mismatched uid/sid cookie is rejected with 403", async () => {
  const adminId = await createConfirmedUser({
    email: `aal1-admin-${randomUUID()}@example.test`,
    password: "StrongPassword123",
    role: "admin",
  });
  const session = await createUserSession({
    userId: adminId,
    email: "aal1-admin@example.test",
    remember: false,
    aal: "aal1",
  });
  await pglite.query(
    `INSERT INTO public.device_sessions(user_id, auth_session_id, device_name, admitted_at, expires_at)
     VALUES ($1, $2, 'Test Browser', now(), now() + interval '12 hours')`,
    [adminId, session.sessionId],
  );

  const jar = getCookieJar();
  const cookieStore = {
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  };
  setAuthSessionCookies(cookieStore, session.accessToken, session.refreshToken, false);

  // 1. Forged static "1" cookie must be rejected
  jar.set(ADMIN_KEY_COOKIE, "1");
  const meStatic = await authRequest(getReq("me"));
  assert.equal(meStatic.status, 200);
  assert.equal(((await meStatic.json()) as { user: { aal: string } }).user.aal, "aal1");
  await assert.rejects(
    () => privileged(true),
    (err: unknown) => err instanceof AuthError && err.status === 403 && err.code === "MFA_REQUIRED",
  );

  // 2. Signed token bound to a different session ID must be rejected
  jar.set(ADMIN_KEY_COOKIE, signAdminKeyToken(adminId, randomUUID(), false));
  const meWrongSid = await authRequest(getReq("me"));
  assert.equal(meWrongSid.status, 200);
  assert.equal(((await meWrongSid.json()) as { user: { aal: string } }).user.aal, "aal1");
  await assert.rejects(
    () => privileged(true),
    (err: unknown) => err instanceof AuthError && err.status === 403 && err.code === "MFA_REQUIRED",
  );

  // 3. Signed token bound to a different user ID must be rejected
  jar.set(ADMIN_KEY_COOKIE, signAdminKeyToken(randomUUID(), session.sessionId, false));
  await assert.rejects(
    () => privileged(false),
    (err: unknown) => err instanceof AuthError && err.status === 403 && err.code === "MFA_REQUIRED",
  );

  // 4. Expired signed token must be rejected
  jar.set(ADMIN_KEY_COOKIE, signAdminKeyToken(adminId, session.sessionId, false, -10));
  await assert.rejects(
    () => privileged(false),
    (err: unknown) => err instanceof AuthError && err.status === 403 && err.code === "MFA_REQUIRED",
  );
});

test("admin-direct-login is rejected with 403 FEATURE_DISABLED in production and without flag, and never auto-promotes", async () => {
  const adminEmail = `direct-admin-${randomUUID()}@example.test`;
  const studentEmail = `direct-student-${randomUUID()}@example.test`;
  await createConfirmedUser({ email: adminEmail, password: "StrongPassword123", role: "admin" });
  const studentId = await createConfirmedUser({
    email: studentEmail,
    password: "StrongPassword123",
    role: "student",
  });

  // Production with flag -> still 403 FEATURE_DISABLED
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  process.env.ENABLE_AGENT_DIRECT_LOGIN = "true";
  const prodRes = await authRequest(
    jsonPost(
      "admin-direct-login",
      { secretKey: STRONG_ADMIN_KEY, email: adminEmail },
      "203.0.113.30",
    ),
  );
  assert.equal(prodRes.status, 403);
  assert.equal(((await prodRes.json()) as { code?: string }).code, "FEATURE_DISABLED");

  // Non-production without flag -> 403 FEATURE_DISABLED
  (process.env as Record<string, string | undefined>).NODE_ENV = "development";
  delete process.env.ENABLE_AGENT_DIRECT_LOGIN;
  const noFlagRes = await authRequest(
    jsonPost(
      "admin-direct-login",
      { secretKey: STRONG_ADMIN_KEY, email: adminEmail },
      "203.0.113.31",
    ),
  );
  assert.equal(noFlagRes.status, 403);
  assert.equal(((await noFlagRes.json()) as { code?: string }).code, "FEATURE_DISABLED");

  // Non-production WITH flag targeting a student -> 403 FORBIDDEN and NO role promotion
  process.env.ENABLE_AGENT_DIRECT_LOGIN = "true";
  const studentRes = await authRequest(
    jsonPost(
      "admin-direct-login",
      { secretKey: STRONG_ADMIN_KEY, email: studentEmail },
      "203.0.113.32",
    ),
  );
  assert.equal(studentRes.status, 403);
  assert.equal(((await studentRes.json()) as { code?: string }).code, "FORBIDDEN");
  const roleRow = await pglite.query<{ role: string }>(
    "SELECT role FROM public.profiles WHERE id = $1",
    [studentId],
  );
  assert.equal(roleRow.rows[0]?.role, "student");

  // Non-production WITH flag targeting a nonexistent email -> 403 ADMIN_ACCOUNT_REQUIRED, no user created
  const missingEmail = `missing-${randomUUID()}@example.test`;
  const missingRes = await authRequest(
    jsonPost(
      "admin-direct-login",
      { secretKey: STRONG_ADMIN_KEY, email: missingEmail },
      "203.0.113.33",
    ),
  );
  assert.equal(missingRes.status, 403);
  assert.equal(((await missingRes.json()) as { code?: string }).code, "ADMIN_ACCOUNT_REQUIRED");
  const createdCheck = await pglite.query("SELECT id FROM auth.users WHERE email = $1", [
    missingEmail,
  ]);
  assert.equal(createdCheck.rows.length, 0);

  // Non-production WITH flag targeting confirmed admin -> 200 and sets signed HMAC cookie
  const okRes = await authRequest(
    jsonPost(
      "admin-direct-login",
      { secretKey: STRONG_ADMIN_KEY, email: adminEmail },
      "203.0.113.34",
    ),
  );
  assert.equal(okRes.status, 200);
  const cookieVal = getCookieJar().get(ADMIN_KEY_COOKIE);
  assert.ok(cookieVal && cookieVal !== "1" && cookieVal.includes("."));
  const ctx = await privileged(true);
  assert.equal(ctx.profile.role, "admin");

  // 6th wrong admin-direct-login attempt -> 429 RATE_LIMITED
  const directIp = "203.0.113.35";
  for (let i = 0; i < 5; i++) {
    const failRes = await authRequest(
      jsonPost("admin-direct-login", { secretKey: `bad-${i}`, email: adminEmail }, directIp),
    );
    assert.equal(failRes.status, 401);
  }
  const rateRes = await authRequest(
    jsonPost("admin-direct-login", { secretKey: STRONG_ADMIN_KEY, email: adminEmail }, directIp),
  );
  assert.equal(rateRes.status, 429);
  assert.equal(((await rateRes.json()) as { code?: string }).code, "RATE_LIMITED");
});

test("valid admin/support login sets verified HMAC cookie and non-admin login clears mm_admin_key_verified", async () => {
  const adminEmail = `staff-admin-${randomUUID()}@example.test`;
  const supportEmail = `staff-support-${randomUUID()}@example.test`;
  const studentEmail = `learner-${randomUUID()}@example.test`;

  const adminId = await createConfirmedUser({
    email: adminEmail,
    password: "StrongPassword123",
    role: "admin",
  });
  const supportId = await createConfirmedUser({
    email: supportEmail,
    password: "StrongPassword123",
    role: "support",
  });
  await createConfirmedUser({
    email: studentEmail,
    password: "StrongPassword123",
    role: "student",
  });

  // 1. Admin login with secretKey
  const adminLogin = await authRequest(
    jsonPost(
      "login",
      {
        email: adminEmail,
        password: "StrongPassword123",
        remember: true,
        admin: true,
        secretKey: STRONG_ADMIN_KEY,
      },
      "203.0.113.40",
    ),
  );
  assert.equal(adminLogin.status, 200);
  assert.equal(((await adminLogin.json()) as { redirect?: string }).redirect, "/admin");
  const adminCookie = getCookieJar().get(ADMIN_KEY_COOKIE);
  assert.ok(adminCookie && adminCookie !== "1" && adminCookie.includes("."));

  const meAdmin = await authRequest(getReq("me"));
  const meAdminBody = (await meAdmin.json()) as { user: { aal: string }; sessionId: string };
  assert.equal(meAdminBody.user.aal, "aal2");
  assert.equal(verifyAdminKeyToken(adminCookie, adminId, meAdminBody.sessionId), true);
  assert.equal((await privileged(true)).user.id, adminId);

  // 2. Support login with secretKey
  getCookieJar().clear();
  const supportLogin = await authRequest(
    jsonPost(
      "login",
      {
        email: supportEmail,
        password: "StrongPassword123",
        remember: false,
        admin: true,
        secretKey: STRONG_ADMIN_KEY,
      },
      "203.0.113.41",
    ),
  );
  assert.equal(supportLogin.status, 200);
  const supportCookie = getCookieJar().get(ADMIN_KEY_COOKIE);
  assert.ok(supportCookie && supportCookie !== "1" && supportCookie.includes("."));
  const meSupportBody = (await (await authRequest(getReq("me"))).json()) as {
    user: { aal: string };
    sessionId: string;
  };
  assert.equal(meSupportBody.user.aal, "aal2");
  assert.equal(verifyAdminKeyToken(supportCookie, supportId, meSupportBody.sessionId), true);
  assert.equal((await privileged(false)).profile.role, "support");
  await assert.rejects(
    () => privileged(true),
    (err: unknown) => err instanceof AuthError && err.status === 403 && err.code === "FORBIDDEN",
  );

  // 3. Non-admin login clears pre-existing mm_admin_key_verified cookie
  getCookieJar().set(ADMIN_KEY_COOKIE, "1");
  const studentLogin = await authRequest(
    jsonPost(
      "login",
      {
        email: studentEmail,
        password: "StrongPassword123",
        remember: false,
        admin: false,
      },
      "203.0.113.42",
    ),
  );
  assert.equal(studentLogin.status, 200);
  assert.equal(getCookieJar().has(ADMIN_KEY_COOKIE), false);
});

test("a short configured admin passkey requires valid staff credentials", async () => {
  const email = `staff-passkey-${randomUUID()}@example.test`;
  const password = "StaffPasswordOnlyForTests123";
  const secretKey = "staff-test-key";
  const userId = await createConfirmedUser({ email, password, role: "admin" });
  process.env.ADMIN_SECRET_KEY = secretKey;

  const keyOnly = await authRequest(jsonPost("admin-passkey-login", { secretKey }, "203.0.113.61"));
  assert.equal(keyOnly.status, 403);
  assert.equal((await keyOnly.json()).code, "STAFF_CREDENTIALS_REQUIRED");
  assert.equal(getCookieJar().has(ADMIN_KEY_COOKIE), false);

  const incorrectPassword = await authRequest(
    jsonPost("login", { email, password: "WrongPassword", secretKey, admin: true }, "203.0.113.62"),
  );
  assert.equal(incorrectPassword.status, 401);
  assert.equal(getCookieJar().has(ADMIN_KEY_COOKIE), false);

  const staffLogin = await authRequest(
    jsonPost("login", { email, password, secretKey, admin: true }, "203.0.113.63"),
  );
  assert.equal(staffLogin.status, 200);
  assert.equal((await privileged(true)).user.id, userId);
});

test("passkey-only admin login works without email/password and DB passkey overrides .env fallback", async () => {
  const adminEmail = `passkey-admin-${randomUUID()}@example.test`;
  const adminId = await createConfirmedUser({
    email: adminEmail,
    password: "UnusedRandomPassword123",
    role: "admin",
  });

  // 1. Wrong passkeys hit 429 RATE_LIMITED after 5 attempts
  for (let i = 0; i < 5; i++) {
    const badRes = await authRequest(
      jsonPost("admin-passkey-login", { secretKey: `wrong-key-${i}` }, "203.0.113.50"),
    );
    assert.equal(badRes.status, 401);
  }
  const throttled = await authRequest(
    jsonPost("admin-passkey-login", { secretKey: STRONG_ADMIN_KEY }, "203.0.113.50"),
  );
  assert.equal(throttled.status, 429);

  // 2. Initial .env fallback works before custom DB passkey is set, granting immediate aal2 access
  const envLogin = await authRequest(
    jsonPost(
      "admin-passkey-login",
      { secretKey: STRONG_ADMIN_KEY, remember: false },
      "203.0.113.51",
    ),
  );
  assert.equal(envLogin.status, 200);
  assert.equal(((await envLogin.json()) as { redirect?: string }).redirect, "/admin");
  const ctx1 = await privileged(true);
  assert.equal(ctx1.user.id, adminId);

  const statusBefore = (await (await authRequest(getReq("admin-passkey"))).json()) as {
    usingDatabasePasskey: boolean;
  };
  assert.equal(statusBefore.usingDatabasePasskey, false);

  // 3. Admin changes passkey in DB; .env key stops working immediately and new DB passkey works
  const customPasskey = "BrandNewAdminPasskey2026!";
  const changeWrongCurrent = await authRequest(
    jsonPost(
      "change-admin-passkey",
      { currentPasskey: "WrongCurrentKey", newPasskey: customPasskey },
      "203.0.113.52",
    ),
  );
  assert.equal(changeWrongCurrent.status, 401);

  const changeOk = await authRequest(
    jsonPost(
      "change-admin-passkey",
      { currentPasskey: STRONG_ADMIN_KEY, newPasskey: customPasskey },
      "203.0.113.53",
    ),
  );
  assert.equal(changeOk.status, 200);
  assert.equal(
    ((await changeOk.json()) as { usingDatabasePasskey?: boolean }).usingDatabasePasskey,
    true,
  );

  getCookieJar().clear();
  const oldEnvAttempt = await authRequest(
    jsonPost("admin-passkey-login", { secretKey: STRONG_ADMIN_KEY }, "203.0.113.54"),
  );
  assert.equal(oldEnvAttempt.status, 401);

  const newDbAttempt = await authRequest(
    jsonPost("admin-passkey-login", { secretKey: customPasskey, remember: true }, "203.0.113.55"),
  );
  assert.equal(newDbAttempt.status, 200);
  const ctx2 = await privileged(true);
  assert.equal(ctx2.user.id, adminId);
});
