import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "./backend/security/content-policy";
import { localDemoEnabled } from "./backend/purchase/mode";

const ACCESS_COOKIE = "mm_access";
const REFRESH_COOKIE = "mm_refresh";

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(
    nonce,
    process.env.NODE_ENV === "development",
    false,
    request.nextUrl.pathname.startsWith("/checkout/"),
    localDemoEnabled(),
  );
  const requestHeaders = new Headers(request.headers);

  // Forward OAuth ?code= on unexpected routes to /auth/callback cleanly.
  if (
    request.nextUrl.searchParams.has("code") &&
    !request.nextUrl.pathname.startsWith("/auth/callback")
  ) {
    const callbackUrl = new URL("/auth/callback", request.url);
    callbackUrl.search = request.nextUrl.search;
    return NextResponse.redirect(callbackUrl, 303);
  }

  const protectedPage = /^\/(dashboard|checkout|indianxtrade-gateway)(\/|$)/.test(
    request.nextUrl.pathname,
  );
  const hasSession = localDemoEnabled()
    ? !!request.cookies.get("mm_local_session")
    : request.cookies.has(ACCESS_COOKIE) || request.cookies.has(REFRESH_COOKIE);

  if (protectedPage && !hasSession) {
    const login = new URL("/login", request.url);
    login.searchParams.set("redirect", request.nextUrl.pathname + request.nextUrl.search);
    const denied = NextResponse.redirect(login);
    denied.headers.set("Content-Security-Policy", policy);
    denied.headers.set("Cache-Control", "private, no-store");
    return denied;
  }

  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|images/|videos/|favicon.ico|robots.txt|sitemap.xml|opengraph-image).*)",
  ],
};
