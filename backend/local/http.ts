import "server-only";
import { cookies } from "next/headers";
import { z } from "zod";
import {
  localSession,
  localSignIn,
  localSignUp,
  localSignOut,
  localRateLimit,
  localUpdateProfile,
  localUpdatePassword,
  localPasskeyStatus,
  localPasskeySignIn,
  localUpdateAdminPasskey,
  LOCAL_SESSION_COOKIE,
} from "./auth";
import { AuthError, appOrigin, body, failure, json, sameOrigin } from "../auth/http";
import { cookiePolicy } from "../auth/cookies";
import { safeNext } from "../auth/policy";
import { ADMIN_KEY_COOKIE } from "../auth/standalone";
export function purchaseOrigin(request: Request) {
  sameOrigin(request);
}
export async function localAuthRequest(request: Request) {
  try {
    const action = new URL(request.url).pathname.replace(/^\/api\/auth\//, "");
    const jar = await cookies();
    if (request.method === "GET") {
      if (action === "options") {
        let canonicalOrigin: string | undefined;
        try {
          canonicalOrigin = appOrigin(request);
        } catch (error) {
          if (process.env.NODE_ENV === "production") throw error;
        }
        return json({
          googleEnabled: false,
          localDemo: true,
          demoLoginHint: process.env.NODE_ENV !== "production",
          ...(canonicalOrigin ? { appOrigin: canonicalOrigin } : {}),
        });
      }
      const user = await localSession(jar.get(LOCAL_SESSION_COOKIE)?.value);
      if (action === "status")
        return json({ authenticated: !!user, localDemo: true, role: user?.role });
      if (action === "me" && user)
        return json({ user: { ...user, aal: "local-demo" }, localDemo: true });
      if (action === "admin-passkey" && user?.role === "admin")
        return json(await localPasskeyStatus());
      return json({ error: "Please sign in to continue." }, 401);
    }
    purchaseOrigin(request);
    if (action === "logout") {
      await localSignOut(jar.get(LOCAL_SESSION_COOKIE)?.value);
      jar.delete(LOCAL_SESSION_COOKIE);
      jar.delete(ADMIN_KEY_COOKIE);
      return json({ redirect: "/login" });
    }
    if (action === "forgot-password")
      return json(
        {
          error:
            "Password recovery is unavailable in the local demo. Use a configured auth environment.",
        },
        503,
      );
    if (request.method === "PATCH" && action === "profile") {
      const user = await localSession(jar.get(LOCAL_SESSION_COOKIE)?.value);
      if (!user) throw new AuthError(401, "Please sign in to continue.");
      const input = z
        .object({
          name: z.string().trim().min(1).max(80),
          phone: z
            .string()
            .trim()
            .max(25)
            .regex(/^[+\d ()-]*$/)
            .optional(),
        })
        .strict()
        .parse(await body(request));
      await localUpdateProfile(user.id, input.name, input.phone);
      return json({
        message: "Profile updated successfully.",
        user: { ...user, name: input.name, phone: input.phone },
      });
    }
    if (request.method === "POST" && action === "password") {
      const user = await localSession(jar.get(LOCAL_SESSION_COOKIE)?.value);
      if (!user) throw new AuthError(401, "Please sign in to continue.");
      const input = z
        .object({
          currentPassword: z.string().min(1).max(128).optional(),
          password: z.string().min(8).max(128),
        })
        .strict()
        .parse(await body(request));
      await localUpdatePassword(user.id, input.currentPassword, input.password);
      return json({ message: "Password updated successfully." });
    }
    if (request.method === "POST" && action === "admin-passkey-login") {
      const input = z
        .object({
          secretKey: z.string().min(1).max(128),
          remember: z.boolean().default(false),
          next: z.string().optional(),
        })
        .strict()
        .parse(await body(request));
      const token = await localPasskeySignIn(input.secretKey, input.remember);
      jar.set(LOCAL_SESSION_COOKIE, token, cookiePolicy(input.remember));
      const nextPath = safeNext(input.next);
      return json({
        redirect: nextPath.startsWith("/admin") ? nextPath : "/admin",
        message: "Admin access granted. Entering workspace…",
      });
    }
    if (request.method === "POST" && action === "change-admin-passkey") {
      const user = await localSession(jar.get(LOCAL_SESSION_COOKIE)?.value);
      if (!user || user.role !== "admin")
        throw new AuthError(403, "Administrator access is required.");
      const input = z
        .object({
          currentPasskey: z.string().max(128).optional(),
          newPasskey: z.string().min(8).max(128),
        })
        .strict()
        .parse(await body(request));
      await localUpdateAdminPasskey(input.currentPasskey || "", input.newPasskey);
      return json({ ok: true, usingDatabasePasskey: true, message: "Admin passkey updated." });
    }
    if (!["login", "signup"].includes(action))
      return json(
        { error: "This account feature requires the configured authentication service." },
        503,
      );
    const input = z
      .object({
        email: z
          .string()
          .trim()
          .email()
          .max(254)
          .transform((v) => v.toLowerCase()),
        password: z.string().min(1).max(128),
        name: z.string().trim().min(2).max(100).optional(),
        next: z.string().optional(),
        remember: z.boolean().optional(),
        admin: z.boolean().optional(),
        secretKey: z.string().optional(),
        phone: z.string().optional(),
      })
      .strict()
      .parse(await body(request));
    if (Buffer.byteLength(input.password, "utf8") > 72)
      throw new AuthError(400, "Local demo passwords must be no longer than 72 UTF-8 bytes.");
    await localRateLimit(`login:${input.email}`);
    if (
      action === "signup" &&
      (input.password.length < 8 ||
        !input.name ||
        !/[A-Z]/.test(input.password) ||
        !/[a-z]/.test(input.password) ||
        !/[0-9]/.test(input.password))
    )
      throw new AuthError(
        400,
        "Provide a name and a password of at least 8 characters with uppercase, lowercase, and a number.",
      );
    const token =
      action === "signup"
        ? await localSignUp(input.name!, input.email, input.password)
        : await localSignIn(input.email, input.password, input.remember === true);
    jar.set(LOCAL_SESSION_COOKIE, token, cookiePolicy(input.remember === true));
    if (action === "signup" || !input.admin) {
      jar.delete(ADMIN_KEY_COOKIE);
    }
    const user = await localSession(token);
    const fallback = user?.role === "admin" ? "/admin" : "/dashboard";
    const redirectUrl =
      user?.role === "admin" &&
      (!input.next || input.next === "/dashboard" || input.next === "/account")
        ? "/admin"
        : safeNext(input.next, fallback);
    return json({ redirect: redirectUrl });
  } catch (error) {
    if (error instanceof z.ZodError)
      return json({ error: "Check your email, password and name." }, 400);
    if (error && typeof error === "object" && "status" in error) {
      const retryAfter =
        "retryAfter" in error &&
        typeof error.retryAfter === "number" &&
        Number.isFinite(error.retryAfter) &&
        error.retryAfter > 0
          ? Math.ceil(error.retryAfter)
          : undefined;
      const code = "code" in error && typeof error.code === "string" ? error.code : undefined;
      return json(
        {
          error: error instanceof Error ? error.message : "Sign in failed.",
          ...(code ? { code } : {}),
        },
        Number(error.status),
        retryAfter !== undefined ? { "Retry-After": String(retryAfter) } : undefined,
      );
    }
    if (error && typeof error === "object" && "code" in error && error.code === "23505")
      return json(
        { error: "An account already exists for this email. Sign in or reset its password." },
        409,
      );
    return failure(error);
  }
}
