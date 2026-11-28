import "server-only";
import { createHmac } from "node:crypto";
import { createPgAdminClient } from "../database/postgres";
import { requireEnv } from "../config/env";

export class AuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = "AUTH_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function appOrigin(request?: Request) {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    const url = new URL(configured);
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      throw new AuthError(503, "Secure application URL is not configured.");
    }
    // Always trust the configured canonical origin so spoofed Host/X-Forwarded-Host headers cannot poison links.
    return url.origin;
  }
  if (request) {
    const forwardedHost = request.headers.get("x-forwarded-host");
    const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
    if (forwardedHost && /^[a-z0-9.-]+(:\d+)?$/i.test(forwardedHost)) {
      return `${forwardedProto}://${forwardedHost}`;
    }
    const host = request.headers.get("host");
    if (host && !host.includes("localhost") && !host.includes("127.0.0.1")) {
      return `https://${host}`;
    }
  }
  const url = new URL(requireEnv("NEXT_PUBLIC_APP_URL"));
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname))
    throw new AuthError(503, "Secure application URL is not configured.");
  return url.origin;
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const expected = new URL(appOrigin(request));
  if (origin === expected.origin) return;
  try {
    const incoming = new URL(origin ?? "");
    if (
      ["localhost", "127.0.0.1"].includes(expected.hostname) &&
      ["localhost", "127.0.0.1"].includes(incoming.hostname) &&
      incoming.protocol === expected.protocol &&
      incoming.port === expected.port
    )
      return;
  } catch {}
  throw new AuthError(403, "This request must come from the application.", "ORIGIN_REQUIRED");
}
export async function body(request: Request, maximumBytes = 16384) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new AuthError(415, "Send a JSON request.");
  const reader = request.body?.getReader();
  if (!reader) throw new AuthError(400, "Invalid request.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximumBytes) {
      await reader.cancel();
      throw new AuthError(413, "Request is too large.");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AuthError(400, "Invalid request.");
  }
}
export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
export function failure(error: unknown) {
  if (error instanceof AuthError)
    return json({ error: error.message, code: error.code }, error.status);
  console.error("Authentication operation failed; sensitive details withheld.");
  return json(
    {
      error: "This action is temporarily unavailable. Please try again.",
      code: "SERVICE_UNAVAILABLE",
    },
    503,
  );
}
function rateLimitSecret(): string {
  const value =
    process.env.RATE_LIMIT_SECRET?.trim() ||
    process.env.AUTH_JWT_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.ADMIN_SECRET_KEY?.trim();
  if (process.env.NODE_ENV === "production") {
    const prodSecret = process.env.RATE_LIMIT_SECRET?.trim() || process.env.AUTH_JWT_SECRET?.trim();
    if (!prodSecret || prodSecret.length < 32) {
      throw new AuthError(503, "Rate limiting secret is not configured.", "INSECURE_CONFIGURATION");
    }
    return prodSecret;
  }
  return value || "dev-only-rate-limit-secret";
}

export async function limit(
  request: Request,
  action: string,
  subject = "",
  maximum = 10,
  seconds = 900,
) {
  const address = process.env.VERCEL
    ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || "unknown"
    : request.headers.get("x-real-ip")?.trim() ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "local";
  const key = createHmac("sha256", rateLimitSecret())
    .update(`${action}:${subject ? "account" : address}:${subject.toLowerCase()}`)
    .digest("hex");
  const { data, error } = await createPgAdminClient().rpc("auth_consume_limit", {
    p_key: key,
    p_limit: maximum,
    p_seconds: seconds,
  });
  if (error) throw new AuthError(503, "Sign-in protection is temporarily unavailable.");
  if (data !== true)
    throw new AuthError(429, "Too many attempts. Please wait and try again.", "RATE_LIMITED");
}
