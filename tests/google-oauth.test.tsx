// @vitest-environment node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const cookieJar = new Map<string, string>();
let pglite: PGlite;

const poolAdapter = {
  query: (text: string, values?: unknown[]) => pglite.query(text, values),
  connect: async () => ({
    query: (text: string, values?: unknown[]) => pglite.query(text, values),
    release: () => {},
  }),
};

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined,
    getAll: () => Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value })),
    has: (name: string) => cookieJar.has(name),
    set: (name: string, value: string) => {
      cookieJar.set(name, value);
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  }),
}));

vi.mock("../backend/database/postgres", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../backend/database/postgres")>();
  return {
    ...actual,
    getPostgresPool: () => poolAdapter as never,
    createPgAdminClient: () => actual.createPgAdminClient(poolAdapter as never),
  };
});

// @ts-expect-error ESM helper without declaration file
import { bootstrapStandalonePostgres } from "../backend/database/standalone-bootstrap.mjs";
import { authRequest, oauthCallback } from "../backend/handlers/auth";

describe("Direct Google OAuth PKCE flow against standalone PostgreSQL", () => {
  const prevEnv = { ...process.env };

  beforeAll(async () => {
    pglite = new PGlite();
    await bootstrapStandalonePostgres(pglite);
    for (const name of readdirSync("backend/database/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      await pglite.exec(readFileSync(`backend/database/migrations/${name}`, "utf8"));
    }
  });

  afterAll(async () => {
    await pglite?.close();
    process.env = prevEnv;
  });

  beforeEach(() => {
    cookieJar.clear();
    vi.restoreAllMocks();
    process.env.LOCAL_DEMO = "false";
    process.env.DB_MODE = "postgres";
    process.env.PROJECT_STAGE = "vps";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    process.env.GOOGLE_OAUTH_CONFIGURED = "true";
    process.env.GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret-value";
    process.env.AUTH_JWT_SECRET = "test-jwt-secret-at-least-32-characters-long";
    process.env.RATE_LIMIT_SECRET = "test-rate-secret-at-least-32-characters-long";
  });

  it("initiates PKCE auth URL with canonical /auth/callback and creates a new verified user session on callback", async () => {
    const startRes = await authRequest(
      new Request("http://localhost:3000/api/auth/google", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ next: "/dashboard?view=explore", remember: true, admin: false }),
      }),
    );
    expect(startRes.status).toBe(200);
    const { url } = (await startRes.json()) as { url: string };
    const authUrl = new URL(url);
    expect(authUrl.origin).toBe("https://accounts.google.com");
    expect(authUrl.searchParams.get("redirect_uri")).toBe("http://localhost:3000/auth/callback");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    const state = authUrl.searchParams.get("state")!;
    const challenge = authUrl.searchParams.get("code_challenge")!;
    expect(cookieJar.has("mm_oauth_pkce")).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const target = String(input);
        if (target === "https://oauth2.googleapis.com/token") {
          const body = new URLSearchParams(String(init?.body ?? ""));
          expect(body.get("redirect_uri")).toBe("http://localhost:3000/auth/callback");
          expect(body.get("code")).toBe("google-auth-code-123");
          const verifier = body.get("code_verifier")!;
          expect(createHash("sha256").update(verifier).digest("base64url")).toBe(challenge);
          return Response.json({ access_token: "google-access-tok" });
        }
        if (target === "https://openidconnect.googleapis.com/v1/userinfo") {
          return Response.json({
            sub: "google-sub-998877",
            email: "new.oauth.learner@example.com",
            email_verified: true,
            name: "OAuth Learner",
          });
        }
        throw new Error(`Unexpected fetch: ${target}`);
      }),
    );

    const callbackRes = await oauthCallback(
      new Request(
        `http://localhost:3000/auth/callback?code=google-auth-code-123&state=${encodeURIComponent(state)}`,
      ),
    );
    expect(callbackRes.status).toBe(303);
    expect(callbackRes.headers.get("location")).toBe(
      "http://localhost:3000/dashboard?view=explore",
    );
    expect(cookieJar.has("mm_access")).toBe(true);
    expect(cookieJar.has("mm_refresh")).toBe(true);
    expect(cookieJar.has("mm_oauth_pkce")).toBe(false);

    const credRes = await pglite.query<{ google_sub: string; email: string }>(
      `SELECT c.google_sub, u.email
       FROM public.auth_credentials c
       JOIN auth.users u ON u.id = c.user_id
       WHERE c.google_sub = $1`,
      ["google-sub-998877"],
    );
    expect(credRes.rows[0]?.email).toBe("new.oauth.learner@example.com");
  });

  it("links google_sub onto an existing email account and rejects tampered state", async () => {
    const existingId = "77777777-7777-4777-8777-777777777777";
    await pglite.query(
      "INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES ($1, 'existing@example.com', '{\"full_name\":\"Existing User\"}')",
      [existingId],
    );

    const startRes = await authRequest(
      new Request("http://localhost:3000/api/auth/google", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ next: "/dashboard?view=explore", remember: false, admin: false }),
      }),
    );
    const { url } = (await startRes.json()) as { url: string };
    const state = new URL(url).searchParams.get("state")!;

    // Tampered state must redirect cleanly to /login?error=oauth without calling Google.
    const badRes = await oauthCallback(
      new Request("http://localhost:3000/auth/callback?code=abc&state=wrong-state"),
    );
    expect(badRes.status).toBe(303);
    expect(badRes.headers.get("location")).toBe("http://localhost:3000/login?error=oauth");

    // Restart with valid state and existing email.
    const startRes2 = await authRequest(
      new Request("http://localhost:3000/api/auth/google", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ next: "/dashboard?view=explore", remember: false, admin: false }),
      }),
    );
    const state2 = new URL(((await startRes2.json()) as { url: string }).url).searchParams.get(
      "state",
    )!;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const target = String(input);
        if (target === "https://oauth2.googleapis.com/token") {
          return Response.json({ access_token: "google-access-existing" });
        }
        if (target === "https://openidconnect.googleapis.com/v1/userinfo") {
          return Response.json({
            sub: "google-sub-existing-1",
            email: "existing@example.com",
            email_verified: true,
            name: "Existing User",
          });
        }
        throw new Error(`Unexpected fetch: ${target}`);
      }),
    );

    const callbackRes = await oauthCallback(
      new Request(
        `http://localhost:3000/auth/callback?code=ok&state=${encodeURIComponent(state2)}`,
      ),
    );
    expect(callbackRes.status).toBe(303);
    expect(callbackRes.headers.get("location")).toBe(
      "http://localhost:3000/dashboard?view=explore",
    );
    expect(state).not.toBe(state2);

    const linked = await pglite.query<{ google_sub: string }>(
      "SELECT google_sub FROM public.auth_credentials WHERE user_id = $1",
      [existingId],
    );
    expect(linked.rows[0]?.google_sub).toBe("google-sub-existing-1");
  });
});
