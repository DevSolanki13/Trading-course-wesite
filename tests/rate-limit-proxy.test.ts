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
        const JAR_KEY = Symbol.for("test.rate-limit.cookie-jar");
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

const JAR_KEY = Symbol.for("test.rate-limit.cookie-jar");
const POOL_KEY = Symbol.for("academy.pg-pool");

function getCookieJar(): Map<string, string> {
  const holder = globalThis as typeof globalThis & { [JAR_KEY]?: Map<string, string> };
  if (!holder[JAR_KEY]) holder[JAR_KEY] = new Map();
  return holder[JAR_KEY]!;
}

let pglite: PGlite;
const prevEnv = { ...process.env };

let authRequest: typeof import("../backend/handlers/auth.ts").authRequest;
let AuthError: typeof import("../backend/auth/http.ts").AuthError;
let clientIp: typeof import("../backend/auth/http.ts").clientIp;
let limit: typeof import("../backend/auth/http.ts").limit;
let normalizeClientIp: typeof import("../backend/auth/http.ts").normalizeClientIp;

const STRONG_JWT_SECRET = "prod-jwt-secret-key-at-least-32-characters-long";
const STRONG_ADMIN_KEY = "prod-admin-secret-key-at-least-32-chars-long";

function jsonPost(path: string, payload: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost:3000/api/auth/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
      ...headers,
    },
    body: JSON.stringify(payload),
  });
}

async function createConfirmedStudent(email: string, password: string) {
  const id = randomUUID();
  const passwordHash = await bcrypt.hash(password, 4);
  await pglite.query(
    `INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data)
     VALUES ($1, $2, now(), $3)`,
    [id, email.toLowerCase(), JSON.stringify({ full_name: "NAT Learner" })],
  );
  await pglite.query(`UPDATE public.profiles SET role = 'student' WHERE id = $1`, [id]);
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
  const httpMod = await import("../backend/auth/http.ts");
  authRequest = authHandlers.authRequest;
  AuthError = httpMod.AuthError;
  clientIp = httpMod.clientIp;
  limit = httpMod.limit;
  normalizeClientIp = httpMod.normalizeClientIp;
});

after(async () => {
  await pglite?.close();
  process.env = prevEnv;
});

beforeEach(async () => {
  getCookieJar().clear();
  await pglite.exec(
    "TRUNCATE TABLE public.auth_rate_limits, public.audit_log, public.device_sessions, public.refresh_tokens, auth.sessions, public.auth_credentials, public.profiles, auth.users CASCADE",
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
  };
  delete process.env.TRUSTED_PROXY;
  delete process.env.VERCEL;
});

test("IPv6 /64 SLAAC normalization collapses host suffixes into one /64 bucket", async () => {
  assert.equal(normalizeClientIp("2001:db8:1:2::1"), "2001:db8:1:2::/64");
  assert.equal(normalizeClientIp("2001:db8:1:2::9999"), "2001:db8:1:2::/64");
  assert.equal(
    normalizeClientIp("[2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd]:443"),
    "2001:db8:1:2::/64",
  );
  assert.equal(normalizeClientIp("[::1]:3000"), "0:0:0:0::/64");

  process.env.TRUSTED_PROXY = "true";

  // 15 attempts split across two host suffixes in the same /64 SLAAC allocation share one bucket.
  for (let i = 0; i < 8; i++) {
    const res = await authRequest(
      jsonPost(
        "verify-admin-key",
        { secretKey: `wrong-a-${i}` },
        { "x-real-ip": "2001:db8:1:2::1" },
      ),
    );
    assert.equal(res.status, 401);
  }
  for (let i = 0; i < 7; i++) {
    const res = await authRequest(
      jsonPost(
        "verify-admin-key",
        { secretKey: `wrong-b-${i}` },
        { "x-real-ip": "2001:db8:1:2::9999" },
      ),
    );
    assert.equal(res.status, 401);
  }

  const throttled = await authRequest(
    jsonPost(
      "verify-admin-key",
      { secretKey: STRONG_ADMIN_KEY },
      { "x-real-ip": "2001:db8:1:2::cafe" },
    ),
  );
  assert.equal(throttled.status, 429);
  assert.equal(((await throttled.json()) as { code?: string }).code, "RATE_LIMITED");
});

test("IPv4-mapped IPv6 addresses unwrap to distinct canonical IPv4 /32 buckets", async () => {
  assert.equal(normalizeClientIp("::ffff:203.0.113.5"), "203.0.113.5");
  assert.equal(normalizeClientIp("::ffff:cb00:7105"), "203.0.113.5");
  assert.equal(normalizeClientIp("[::FFFF:203.0.113.99]:8443"), "203.0.113.99");
  assert.equal(normalizeClientIp("198.51.100.42:54321"), "198.51.100.42");

  process.env.TRUSTED_PROXY = "true";

  for (let i = 0; i < 15; i++) {
    const res = await authRequest(
      jsonPost(
        "verify-admin-key",
        { secretKey: `wrong-${i}` },
        { "x-real-ip": "::ffff:203.0.113.5" },
      ),
    );
    assert.equal(res.status, 401);
  }

  const blocked = await authRequest(
    jsonPost(
      "verify-admin-key",
      { secretKey: STRONG_ADMIN_KEY },
      { "x-real-ip": "::ffff:cb00:7105" },
    ),
  );
  assert.equal(blocked.status, 429);
  assert.equal(((await blocked.json()) as { code?: string }).code, "RATE_LIMITED");

  // Unwrapped ::ffff:203.0.113.99 has an independent /32 bucket and is unaffected.
  const distinctIpv4 = await authRequest(
    jsonPost(
      "verify-admin-key",
      { secretKey: STRONG_ADMIN_KEY },
      { "x-real-ip": "::ffff:203.0.113.99" },
    ),
  );
  assert.equal(distinctIpv4.status, 200);
});

test("rotating x-real-ip and x-forwarded-for with TRUSTED_PROXY unset falls back to local and returns 429", async () => {
  for (let i = 0; i < 15; i++) {
    const req = jsonPost(
      "verify-admin-key",
      { secretKey: `spoof-${i}` },
      {
        "x-real-ip": `198.51.100.${i + 1}`,
        "x-forwarded-for": `203.0.113.${i + 10}, 10.0.0.${i + 1}`,
      },
    );
    assert.equal(clientIp(req), "local");
    const res = await authRequest(req);
    assert.equal(res.status, 401);
  }

  const throttled = await authRequest(
    jsonPost(
      "verify-admin-key",
      { secretKey: STRONG_ADMIN_KEY },
      {
        "x-real-ip": "198.51.100.250",
        "x-forwarded-for": "203.0.113.250",
      },
    ),
  );
  assert.equal(throttled.status, 429);
  assert.equal(((await throttled.json()) as { code?: string }).code, "RATE_LIMITED");
});

test("with TRUSTED_PROXY=true, x-real-ip beats forged x-forwarded-for and allows 12 NAT users while blocking IP bursts", async () => {
  process.env.TRUSTED_PROXY = "true";

  const reqWithBoth = jsonPost(
    "login",
    {},
    {
      "x-real-ip": "203.0.113.77",
      "x-forwarded-for": "198.51.100.1, 198.51.100.2",
    },
  );
  assert.equal(clientIp(reqWithBoth), "203.0.113.77");

  const reqXffFallback = jsonPost(
    "login",
    {},
    {
      "x-forwarded-for": "198.51.100.1, 203.0.113.88",
    },
  );
  assert.equal(clientIp(reqXffFallback), "203.0.113.88");

  const sharedNatIp = "203.0.113.50";
  const password = "StrongPassword123";
  const userEmails: string[] = [];
  for (let i = 0; i < 12; i++) {
    const email = `nat-user-${i}-${randomUUID()}@example.test`;
    await createConfirmedStudent(email, password);
    userEmails.push(email);
  }

  // 12 distinct learners behind the same NAT IP succeed even when forging varying x-forwarded-for headers.
  for (let i = 0; i < userEmails.length; i++) {
    getCookieJar().clear();
    const res = await authRequest(
      jsonPost(
        "login",
        { email: userEmails[i], password },
        {
          "x-real-ip": sharedNatIp,
          "x-forwarded-for": `198.51.100.${i + 1}`,
        },
      ),
    );
    assert.equal(res.status, 200);
  }

  // Remaining IP budget from 60 is 48 attempts; exhausting it across rotating emails blocks the attacker at 429.
  for (let i = 0; i < 48; i++) {
    const res = await authRequest(
      jsonPost(
        "login",
        { email: `flood-${i}@example.test`, password: "WrongPassword123" },
        {
          "x-real-ip": sharedNatIp,
          "x-forwarded-for": `192.0.2.${(i % 200) + 1}`,
        },
      ),
    );
    assert.equal(res.status, 401);
  }

  const burstBlocked = await authRequest(
    jsonPost(
      "login",
      { email: "fresh-user@example.test", password: "WrongPassword123" },
      {
        "x-real-ip": sharedNatIp,
        "x-forwarded-for": "192.0.2.250",
      },
    ),
  );
  assert.equal(burstBlocked.status, 429);
  assert.equal(((await burstBlocked.json()) as { code?: string }).code, "RATE_LIMITED");
});

test("authenticated non-auth subject buckets do not cap distinct userIds sharing one IP", async () => {
  process.env.TRUSTED_PROXY = "true";
  const sharedIp = "203.0.113.60";

  // 45 distinct authenticated users on one shared NAT IP each invoke purchase:create (limit 30/user) without IP cap.
  for (let i = 0; i < 45; i++) {
    const req = new Request("http://localhost:3000/api/purchase/create", {
      method: "POST",
      headers: { "x-real-ip": sharedIp },
    });
    await limit(req, "purchase:create", `user-${i}`, 30, 60);
  }

  // A single user exceeding their own 30-attempt allowance is still throttled.
  const targetUser = "user-capped";
  for (let i = 0; i < 30; i++) {
    const req = new Request("http://localhost:3000/api/purchase/create", {
      method: "POST",
      headers: { "x-real-ip": sharedIp },
    });
    await limit(req, "purchase:create", targetUser, 30, 60);
  }
  await assert.rejects(
    () =>
      limit(
        new Request("http://localhost:3000/api/purchase/create", {
          method: "POST",
          headers: { "x-real-ip": sharedIp },
        }),
        "purchase:create",
        targetUser,
        30,
        60,
      ),
    (err: unknown) => err instanceof AuthError && err.status === 429 && err.code === "RATE_LIMITED",
  );
});
