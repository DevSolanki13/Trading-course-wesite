import type { IncomingMessage } from "node:http";
import { localDemoEnabled } from "../purchase/mode.ts";
import { LOCAL_SESSION_COOKIE, localSession } from "../local/auth.ts";
import { ACCESS_COOKIE, REFRESH_COOKIE, verifyAccessToken } from "../auth/standalone.ts";
import { tokenDigest } from "../auth/crypto.ts";
import { createPgAdminClient, getPostgresPool } from "../database/postgres.ts";
import { resolveRuntimeOrigin } from "../auth/cookies.ts";
import { hasEnrolledCourse } from "./service.ts";

export interface WsViewer {
  id: string;
  name: string;
  role: "admin" | "support" | "student";
  canReply: boolean;
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

/** Validates Origin header on WebSocket upgrade to prevent Cross-Site WebSocket Hijacking (CSWSH). */
export function isAllowedWsOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host.toLowerCase() === host.toLowerCase()) {
      return true;
    }
    const configuredOrigin = resolveRuntimeOrigin();
    if (configuredOrigin && originUrl.origin === configuredOrigin) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function resolveUserIdFromCookies(
  cookies: Record<string, string>,
): Promise<{ userId: string; email?: string } | null> {
  const claims = verifyAccessToken(cookies[ACCESS_COOKIE]);
  if (claims) {
    return { userId: claims.sub, email: claims.email };
  }

  const refreshToken = cookies[REFRESH_COOKIE];
  if (!refreshToken) return null;

  try {
    const hash = tokenDigest(refreshToken);
    const res = await getPostgresPool().query<{ user_id: string }>(
      `select user_id
       from public.refresh_tokens
       where token_hash = $1
         and revoked_at is null
         and used_at is null
         and expires_at > now()
       limit 1`,
      [hash],
    );
    if (!res.rows[0]?.user_id) return null;
    return { userId: res.rows[0].user_id };
  } catch (err) {
    console.warn("[ws-auth] refresh token lookup failed:", err);
    return null;
  }
}

export async function authenticateWsRequest(req: IncomingMessage): Promise<WsViewer | null> {
  const cookies = parseCookieHeader(req.headers.cookie);

  let baseViewer: Omit<WsViewer, "canReply"> | null = null;
  if (localDemoEnabled()) {
    const token = cookies[LOCAL_SESSION_COOKIE];
    const session = await localSession(token);
    if (!session) {
      console.warn("[ws-auth] local session missing or invalid");
      return null;
    }
    baseViewer = {
      id: session.id,
      name: session.name || session.email,
      role: session.role,
    };
  } else {
    const resolved = await resolveUserIdFromCookies(cookies);
    if (!resolved) {
      console.warn("[ws-auth] access and refresh cookies missing/expired");
      return null;
    }

    const admin = createPgAdminClient();
    const { data: profile, error } = await admin
      .from<{
        id: string;
        full_name: string;
        role: "admin" | "support" | "student";
        blocked: boolean;
      }>("profiles")
      .select("id,full_name,role,blocked")
      .eq("id", resolved.userId)
      .maybeSingle();

    if (error || !profile || profile.blocked) {
      console.warn("[ws-auth] profile missing or blocked", { userId: resolved.userId, error });
      return null;
    }
    baseViewer = {
      id: profile.id,
      name: profile.full_name || resolved.email || "Member",
      role: profile.role,
    };
  }

  const canReply =
    baseViewer.role === "admin" ||
    baseViewer.role === "support" ||
    (await hasEnrolledCourse(baseViewer.id));

  return { ...baseViewer, canReply };
}
