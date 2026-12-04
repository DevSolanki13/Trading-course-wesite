import "server-only";
import { cookies } from "next/headers";
import { createPgAdminClient, type DbAdminClient } from "../database/postgres";
import { AuthError } from "./http";
import { deviceName, isPrivileged, safeNext } from "./policy";
import { cookiePolicy } from "./cookies";
import {
  ACCESS_COOKIE,
  ADMIN_KEY_COOKIE,
  REFRESH_COOKIE,
  type AccessTokenClaims,
  rotateRefreshToken,
  setAuthSessionCookies,
  verifyAccessToken,
  verifyAdminKeyToken,
} from "./standalone";

type SessionUser = {
  id: string;
  email: string | null;
  email_confirmed_at: string | null;
};

type SessionProfile = {
  id: string;
  full_name: string;
  phone: string | null;
  role: "admin" | "student" | "support";
  blocked: boolean;
};

export type Identity = {
  admin: DbAdminClient;
  user: SessionUser;
  profile: SessionProfile;
  sessionId: string;
  aal: "aal1" | "aal2";
  accessToken: string;
};

async function resolveClaimsFromCookies(): Promise<{
  claims: AccessTokenClaims;
  accessToken: string;
}> {
  const store = await cookies();
  const accessCookie = store.get(ACCESS_COOKIE)?.value;
  const verified = verifyAccessToken(accessCookie);
  if (verified) {
    return { claims: verified, accessToken: accessCookie! };
  }

  const refreshCookie = store.get(REFRESH_COOKIE)?.value;
  if (!refreshCookie) {
    throw new AuthError(401, "Please sign in to continue.", "SIGN_IN_REQUIRED");
  }

  const remember = store.get("mm_remember")?.value === "1";
  const rotated = await rotateRefreshToken(refreshCookie, remember);
  if (!rotated) {
    throw new AuthError(401, "Your session has expired. Please sign in again.", "SIGN_IN_REQUIRED");
  }

  setAuthSessionCookies(store, rotated.accessToken, rotated.refreshToken, remember);
  return {
    claims: {
      sub: rotated.userId,
      session_id: rotated.sessionId,
      email: rotated.email,
      aal: rotated.aal,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 15 * 60,
    },
    accessToken: rotated.accessToken,
  };
}

export async function identity(): Promise<Identity> {
  const { claims, accessToken } = await resolveClaimsFromCookies();
  const admin = createPgAdminClient();
  const [authRes, profileRes] = await Promise.all([
    admin.auth.admin.getUserById(claims.sub),
    admin
      .from<SessionProfile>("profiles")
      .select("id,full_name,phone,role,blocked")
      .eq("id", claims.sub)
      .single(),
  ]);
  const authUser = authRes.data?.user;
  if (authRes.error || !authUser) {
    throw new AuthError(401, "Please sign in to continue.", "SIGN_IN_REQUIRED");
  }
  if (!authUser.email_confirmed_at) {
    throw new AuthError(403, "Verify your email before signing in.", "EMAIL_UNVERIFIED");
  }
  if (profileRes.error || !profileRes.data) {
    throw new AuthError(503, "Account information is temporarily unavailable.");
  }
  if (profileRes.data.blocked) {
    throw new AuthError(403, "This account is unavailable. Contact support.", "ACCOUNT_BLOCKED");
  }
  return {
    admin,
    user: {
      id: authUser.id,
      email: authUser.email,
      email_confirmed_at: authUser.email_confirmed_at ? String(authUser.email_confirmed_at) : null,
    },
    profile: profileRes.data,
    sessionId: claims.session_id,
    aal: claims.aal,
    accessToken,
  };
}

type AdmittedContextPayload = {
  profile: SessionProfile | null;
  admitted: boolean;
  device?: {
    revoked_at: string | null;
    expires_at: string;
    admitted_at: string | null;
  } | null;
};

export async function admitted(): Promise<Identity> {
  const { claims, accessToken } = await resolveClaimsFromCookies();
  const admin = createPgAdminClient();

  const [authRes, rpcRes] = await Promise.all([
    admin.auth.admin.getUserById(claims.sub),
    admin.rpc<AdmittedContextPayload>("auth_admitted_context", {
      p_user: claims.sub,
      p_session: claims.session_id,
    }),
  ]);

  const authUser = authRes.data?.user;
  if (authRes.error || !authUser) {
    throw new AuthError(401, "Please sign in to continue.", "SIGN_IN_REQUIRED");
  }
  if (!authUser.email_confirmed_at) {
    throw new AuthError(403, "Verify your email before signing in.", "EMAIL_UNVERIFIED");
  }
  if (rpcRes.error) {
    throw new AuthError(503, "Session protection is temporarily unavailable.");
  }
  const payload = rpcRes.data;
  if (!payload?.profile) {
    throw new AuthError(503, "Account information is temporarily unavailable.");
  }
  if (payload.profile.blocked) {
    throw new AuthError(403, "This account is unavailable. Contact support.", "ACCOUNT_BLOCKED");
  }

  const context: Identity = {
    admin,
    user: {
      id: authUser.id,
      email: authUser.email,
      email_confirmed_at: authUser.email_confirmed_at ? String(authUser.email_confirmed_at) : null,
    },
    profile: payload.profile,
    sessionId: claims.session_id,
    aal: claims.aal,
    accessToken,
  };

  if (payload.admitted !== true) {
    const device = payload.device;
    if (
      device &&
      !device.revoked_at &&
      Date.parse(device.expires_at) > Date.now() &&
      !device.admitted_at
    ) {
      if (isPrivileged(context.profile.role)) {
        await admin
          .from("device_sessions")
          .update({
            admitted_at: new Date().toISOString(),
            last_active_at: new Date().toISOString(),
          })
          .eq("user_id", context.user.id)
          .eq("auth_session_id", claims.session_id);
        return context;
      }
      throw new AuthError(409, "Choose a device to sign out before continuing.", "DEVICE_LIMIT");
    }
    throw new AuthError(401, "This session has ended. Please sign in again.", "SESSION_REVOKED");
  }

  return context;
}

export async function privileged(adminOnly = false) {
  const context = await admitted();
  if (adminOnly ? context.profile.role !== "admin" : !isPrivileged(context.profile.role))
    throw new AuthError(403, "You do not have permission for this action.", "FORBIDDEN");
  const store = await cookies();
  const keyVerified = verifyAdminKeyToken(
    store.get(ADMIN_KEY_COOKIE)?.value,
    context.user.id,
    context.sessionId,
  );
  if (context.aal !== "aal2" && !keyVerified)
    throw new AuthError(403, "Verify an authenticator code to continue.", "MFA_REQUIRED");
  return context;
}

export async function admission(
  context: Identity,
  request: Request,
  replace: string | null = null,
) {
  const remember = (await cookies()).get("mm_remember")?.value === "1";
  const { data, error } = await context.admin.rpc("auth_admit_device", {
    p_user: context.user.id,
    p_session: context.sessionId,
    p_name: deviceName(request.headers.get("user-agent") ?? ""),
    p_remember: remember,
    p_replace: replace,
  });
  if (error) throw new AuthError(503, "Device admission is temporarily unavailable.");
  if (data === "blocked" || data === "revoked")
    throw new AuthError(401, "This session has ended. Please sign in again.", "SESSION_REVOKED");
  if (data === "invalid_device")
    throw new AuthError(400, "That device is no longer available. Refresh and try again.");
  if (data === "limit" && isPrivileged(context.profile.role)) {
    await context.admin
      .from("device_sessions")
      .update({ admitted_at: new Date().toISOString(), last_active_at: new Date().toISOString() })
      .eq("user_id", context.user.id)
      .eq("auth_session_id", context.sessionId);
    return "admitted";
  }
  return data as "admitted" | "limit";
}

export async function setRemember(remember: boolean) {
  (await cookies()).set("mm_remember", remember ? "1" : "0", cookiePolicy(remember));
}

export function destination(state: string, next: unknown, context: Identity) {
  if (state === "limit" && !isPrivileged(context.profile.role))
    return `/auth/devices?next=${encodeURIComponent(safeNext(next, "/dashboard?view=explore"))}`;
  return safeNext(next, isPrivileged(context.profile.role) ? "/admin" : "/dashboard?view=explore");
}

export async function audit(context: Identity, action: string, target: string) {
  const { error } = await context.admin
    .from("audit_log")
    .insert({ actor_id: context.user.id, action, target_type: "account", target_id: target });
  if (error) throw new AuthError(503, "Security logging is temporarily unavailable.");
}
