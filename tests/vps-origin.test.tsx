import { afterEach, describe, expect, it, vi } from "vitest";

const connectionSpy = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: connectionSpy,
  };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("@/backend/public/catalogue", () => ({
  publicCatalog: async () => null,
}));
vi.mock("@/frontend/layouts/root-layout", () => ({
  default: ({ children }: { children: unknown }) => children,
}));

import { generateMetadata } from "../app/layout";
import { cookiePolicy, secureCookies } from "../backend/auth/cookies";
import { AuthError, appOrigin, sameOrigin } from "../backend/auth/http";
import { authRequest } from "../backend/handlers/auth";
import { purchaseOrigin } from "../backend/local/http";
import { sendNotification } from "../backend/notifications/delivery";
import { siteOrigin } from "../frontend/lib/metadata";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  connectionSpy.mockClear();
});

describe("VPS origin enforcement", () => {
  it("ignores spoofed x-forwarded-host headers when NEXT_PUBLIC_APP_URL is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://academy.example.com");
    const req = new Request("http://127.0.0.1:3000/api/auth/google", {
      headers: {
        "x-forwarded-host": "evil.attacker.invalid",
        "x-forwarded-proto": "http",
        host: "evil.attacker.invalid",
      },
    });
    expect(appOrigin(req)).toBe("https://academy.example.com");
  });

  it("prefers runtime APP_URL in production for sameOrigin, Secure cookies, and metadataBase", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("APP_URL", "https://academy.indianxtrade.com");
    vi.stubEnv("PROJECT_STAGE", "vps");

    const validReq = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: { origin: "https://academy.indianxtrade.com" },
    });
    const staleBuildReq = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });

    expect(appOrigin(validReq)).toBe("https://academy.indianxtrade.com");
    expect(() => sameOrigin(validReq)).not.toThrow();
    expect(() => purchaseOrigin(validReq)).not.toThrow();
    expect(() => sameOrigin(staleBuildReq)).toThrowError(AuthError);
    expect(secureCookies()).toBe(true);
    expect(cookiePolicy().secure).toBe(true);
    expect(siteOrigin().origin).toBe("https://academy.indianxtrade.com");

    const meta = await generateMetadata();
    expect(connectionSpy).toHaveBeenCalledTimes(1);
    expect(meta.metadataBase?.origin).toBe("https://academy.indianxtrade.com");

    const optionsRes = await authRequest(
      new Request("http://127.0.0.1:3000/api/auth/options", { method: "GET" }),
    );
    expect(optionsRes.status).toBe(200);
    expect(await optionsRes.json()).toMatchObject({
      appOrigin: "https://academy.indianxtrade.com",
    });
  });

  it("fails closed with 503 in production when APP_URL and NEXT_PUBLIC_APP_URL are unset even with X-Forwarded-Host", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("PROJECT_STAGE", "vps");

    const spoofedReq = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: {
        origin: "https://evil.com",
        "x-forwarded-host": "evil.com",
        "x-forwarded-proto": "https",
        host: "evil.com",
      },
    });

    expect(() => appOrigin(spoofedReq)).toThrowError(AuthError);
    try {
      appOrigin(spoofedReq);
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).status).toBe(503);
    }
    try {
      sameOrigin(spoofedReq);
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).status).toBe(503);
    }
    try {
      purchaseOrigin(spoofedReq);
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).status).toBe(503);
    }

    const optionsRes = await authRequest(
      new Request("http://127.0.0.1:3000/api/auth/options", { method: "GET" }),
    );
    expect(optionsRes.status).toBe(503);
  });

  it("fails closed with 503 in production when configured origin is non-HTTPS on a non-local host", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "http://academy.indianxtrade.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    const req = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: { origin: "http://academy.indianxtrade.com" },
    });

    try {
      appOrigin(req);
      throw new Error("Expected appOrigin to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).status).toBe(503);
    }
  });

  it("supports custom local HTTP ports without requiring Secure cookies", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "http://127.0.0.1:3022");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    const req127 = new Request("http://127.0.0.1:3022/api/auth/login", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:3022" },
    });
    const reqLocalhost = new Request("http://localhost:3022/api/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:3022" },
    });

    expect(appOrigin(req127)).toBe("http://127.0.0.1:3022");
    expect(() => sameOrigin(req127)).not.toThrow();
    expect(() => sameOrigin(reqLocalhost)).not.toThrow();
    expect(() => purchaseOrigin(req127)).not.toThrow();
    expect(secureCookies()).toBe(false);
    expect(cookiePolicy().secure).toBe(false);
    expect(siteOrigin().origin).toBe("http://127.0.0.1:3022");
  });

  it("uses runtime APP_URL over NEXT_PUBLIC_APP_URL in notification email links", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 200 }));
    const sent = await sendNotification(
      {
        id: "notice-1",
        dedupe_key: "purchase:order-1",
        subject: "Receipt ready",
        body: "Payment confirmed.",
        attempts: 1,
        claimed_until: new Date(Date.now() + 60_000).toISOString(),
        delivery_started_at: new Date().toISOString(),
      },
      "learner@example.invalid",
      {
        RESEND_API_KEY: "test-key",
        RESEND_FROM_EMAIL: "noreply@example.invalid",
        APP_URL: "https://academy.indianxtrade.com",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      },
      fetcher,
    );

    expect(sent).toBe(true);
    const payload = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body));
    expect(payload.html).toContain("https://academy.indianxtrade.com/dashboard?view=billing");
  });
});
