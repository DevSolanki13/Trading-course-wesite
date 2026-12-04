import "server-only";
import { createHmac } from "node:crypto";
import { createPgAdminClient } from "../database/postgres";
import { configuredValue } from "../config/environment";
import { isLocalOriginHost, resolveRuntimeOrigin, runtimeAppUrl } from "./cookies";
import { PasswordPoolOverloadError } from "./password";

export { runtimeAppUrl };

export class AuthError extends Error {
  status: number;
  code: string;
  retryAfter?: number;
  constructor(status: number, message: string, code = "AUTH_ERROR", retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    if (retryAfter !== undefined && Number.isFinite(retryAfter) && retryAfter > 0) {
      this.retryAfter = Math.ceil(retryAfter);
    }
  }
}
export function appOrigin(request?: Request): string {
  const configured = runtimeAppUrl();
  if (configured) {
    if (!configuredValue(configured)) {
      throw new AuthError(
        503,
        "Secure application URL is not configured.",
        "INSECURE_CONFIGURATION",
      );
    }
    const resolved = resolveRuntimeOrigin();
    if (!resolved) {
      throw new AuthError(
        503,
        "Secure application URL is not configured.",
        "INSECURE_CONFIGURATION",
      );
    }
    // Always trust the configured canonical origin so spoofed Host/X-Forwarded-Host headers cannot poison links.
    return resolved;
  }
  if (process.env.NODE_ENV === "production") {
    throw new AuthError(503, "Secure application URL is not configured.", "INSECURE_CONFIGURATION");
  }
  if (request) {
    try {
      const reqUrl = new URL(request.url);
      if (
        reqUrl.protocol === "https:" ||
        (reqUrl.protocol === "http:" && isLocalOriginHost(reqUrl.hostname))
      ) {
        return reqUrl.origin;
      }
    } catch {}
  }
  return "http://localhost:3000";
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const expected = new URL(appOrigin(request));
  if (origin === expected.origin) return;
  try {
    const incoming = new URL(origin ?? "");
    if (
      isLocalOriginHost(expected.hostname) &&
      isLocalOriginHost(incoming.hostname) &&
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
export function json(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders,
    },
  });
}
export function failure(error: unknown) {
  if (error instanceof AuthError || error instanceof PasswordPoolOverloadError) {
    const retryAfter =
      error.retryAfter !== undefined && Number.isFinite(error.retryAfter) && error.retryAfter > 0
        ? { "Retry-After": String(Math.ceil(error.retryAfter)) }
        : undefined;
    return json({ error: error.message, code: error.code }, error.status, retryAfter);
  }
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

export type LimitOptions = {
  ipMax?: number;
};

function parseIpv4Octets(value: string): [number, number, number, number] | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    octets.push(n);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function parseIpv4(value: string): string | null {
  const octets = parseIpv4Octets(value);
  return octets ? octets.join(".") : null;
}

/**
 * Normalizes a client IP string for rate-limit bucketing:
 * strips brackets/ports, unwraps ::ffff: IPv4-mapped addresses to IPv4 /32,
 * and normalizes true IPv6 addresses to their canonical /64 prefix.
 */
export function normalizeClientIp(raw: string): string | null {
  let candidate = raw.trim();
  if (!candidate) return null;

  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx <= 1) return null;
    const suffix = candidate.slice(closeIdx + 1);
    if (suffix && !/^:\d+$/.test(suffix)) return null;
    candidate = candidate.slice(1, closeIdx);
  }

  if (candidate.includes(":")) {
    const zoneIdx = candidate.indexOf("%");
    if (zoneIdx !== -1) {
      candidate = candidate.slice(0, zoneIdx);
    }
  }

  const firstColon = candidate.indexOf(":");
  if (firstColon === -1) {
    return parseIpv4(candidate);
  }
  if (candidate.indexOf(":", firstColon + 1) === -1) {
    const port = candidate.slice(firstColon + 1);
    if (!/^\d+$/.test(port)) return null;
    return parseIpv4(candidate.slice(0, firstColon));
  }

  let ipv6 = candidate.toLowerCase();
  if (ipv6.includes(".")) {
    const lastColon = ipv6.lastIndexOf(":");
    if (lastColon === -1) return null;
    const octets = parseIpv4Octets(ipv6.slice(lastColon + 1));
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    ipv6 = `${ipv6.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = ipv6.split("::");
  if (halves.length > 2) return null;

  let groups: string[];
  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  } else {
    groups = ipv6.split(":");
    if (groups.length !== 8) return null;
  }

  const hextets: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    hextets.push(Number.parseInt(group, 16));
  }

  if (
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0xffff
  ) {
    return [
      (hextets[6] >> 8) & 0xff,
      hextets[6] & 0xff,
      (hextets[7] >> 8) & 0xff,
      hextets[7] & 0xff,
    ].join(".");
  }

  return `${hextets[0].toString(16)}:${hextets[1].toString(16)}:${hextets[2].toString(16)}:${hextets[3].toString(16)}::/64`;
}

/**
 * Extracts and normalizes the client IP bucket, ignoring proxy headers unless
 * TRUSTED_PROXY="true" (or running on Vercel).
 */
export function clientIp(request: Request): string {
  if (process.env.VERCEL) {
    const raw = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (!raw) return "unknown";
    return normalizeClientIp(raw) ?? "unknown";
  }

  if (process.env.TRUSTED_PROXY !== "true") {
    return "local";
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    const normalized = normalizeClientIp(realIp);
    if (normalized) return normalized;
  }

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    for (let i = entries.length - 1; i >= 0; i--) {
      const normalized = normalizeClientIp(entries[i]);
      if (normalized) return normalized;
    }
  }

  return "local";
}

async function consumeRateLimitBucket(bucketKey: string, maximum: number, seconds: number) {
  const key = createHmac("sha256", rateLimitSecret()).update(bucketKey).digest("hex");
  const { data, error } = await createPgAdminClient().rpc("auth_consume_limit", {
    p_key: key,
    p_limit: maximum,
    p_seconds: seconds,
  });
  if (error) throw new AuthError(503, "Sign-in protection is temporarily unavailable.");
  if (data !== true)
    throw new AuthError(429, "Too many attempts. Please wait and try again.", "RATE_LIMITED");
}

export async function limit(
  request: Request,
  action: string,
  subject = "",
  maximum = 10,
  seconds = 900,
  options?: LimitOptions,
) {
  const normalizedSubject = subject.trim().toLowerCase();
  if (!normalizedSubject || options?.ipMax !== undefined) {
    const ipBucket = clientIp(request);
    await consumeRateLimitBucket(`${action}:ip:${ipBucket}`, options?.ipMax ?? maximum, seconds);
  }
  if (normalizedSubject) {
    await consumeRateLimitBucket(`${action}:account:${normalizedSubject}`, maximum, seconds);
  }
}
