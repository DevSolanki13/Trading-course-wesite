import { afterEach, describe, expect, it, vi } from "vitest";
import { appOrigin } from "../backend/auth/http";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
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
});
