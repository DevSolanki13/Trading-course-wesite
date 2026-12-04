export function isLocalOriginHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

const PUBLIC_APP_URL_KEY = ["NEXT", "PUBLIC", "APP", "URL"].join("_");

export function runtimeAppUrl(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return env.APP_URL?.trim() || env[PUBLIC_APP_URL_KEY]?.trim() || undefined;
}

export function resolveRuntimeOrigin(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const configured = runtimeAppUrl(env);
  if (!configured) return undefined;
  try {
    const url = new URL(configured);
    if (
      url.username ||
      url.password ||
      (url.protocol !== "https:" && (url.protocol !== "http:" || !isLocalOriginHost(url.hostname)))
    ) {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}

export function secureCookies(env: Record<string, string | undefined> = process.env): boolean {
  const configured = runtimeAppUrl(env);
  if (!configured) return env.NODE_ENV === "production";
  try {
    return new URL(configured).protocol === "https:";
  } catch {
    return env.NODE_ENV === "production";
  }
}

export function cookiePolicy(remember = false) {
  return {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax" as const,
    path: "/",
    ...(remember ? { maxAge: 60 * 60 * 24 * 30 } : {}),
  };
}
