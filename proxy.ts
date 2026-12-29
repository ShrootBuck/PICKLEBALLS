import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { SESSION_COOKIES } from "@/lib/session-cookies";

// Defense in depth: per-route `requirePageMembership` / `getRequestMembership`
// is still the source of truth. This just fails closed before routing when a
// future route forgets its check — no session cookie, no dashboard.
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (
    path === "/api/messages" ||
    path.startsWith("/api/messages/") ||
    path === "/api/bucket-list" ||
    path.startsWith("/api/bucket-list/")
  )
    return NextResponse.json(
      { error: "This feature has been retired." },
      { status: 410 },
    );
  // Old links and installed shortcuts to retired pages land on Today.
  if (
    path === "/messages" ||
    path.startsWith("/messages/") ||
    path === "/bucket-list" ||
    path.startsWith("/bucket-list/")
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  const publisherHome = path === "/" && !hasSession;
  const publisherFeed = path === "/feed" && hasSession;
  const publicDemo = path === "/demo" || path.startsWith("/demo/");
  if (publisherHome || publisherFeed || publicDemo || path === "/changelog") {
    const forwarded = new Headers(request.headers);
    forwarded.delete("x-publisher-nonce");
    const live =
      process.env.NODE_ENV === "production" &&
      request.headers.get("host") === "pickle-balls.com";
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
    const policy = `default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; script-src 'nonce-${nonce}' 'strict-dynamic' 'unsafe-inline' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; frame-src https:;${publisherFeed ? " media-src 'self' blob: https:;" : ""} connect-src 'self' https:${publisherFeed ? " wss://pickle-balls.com" : ""}; font-src 'self' data: https:; worker-src 'self' blob:`;
    if (live) {
      forwarded.set("x-publisher-nonce", nonce);
      forwarded.set("content-security-policy", policy);
    }
    const response = NextResponse.next({ request: { headers: forwarded } });
    if (live) response.headers.set("content-security-policy", policy);
    return response;
  }
  // `/` is the public landing page for logged-out visitors; the dashboard
  // layout and Today page branch on the session themselves.
  if (
    request.nextUrl.pathname === "/" ||
    path === "/sign-in" ||
    path === "/sign-up" ||
    path === "/support" ||
    path.startsWith("/join/") ||
    request.nextUrl.pathname === "/privacy" ||
    request.nextUrl.pathname === "/ingest" ||
    request.nextUrl.pathname.startsWith("/ingest/") ||
    request.nextUrl.pathname === "/help" ||
    request.nextUrl.pathname === "/api/health" ||
    // These two routes authenticate a scoped device or site token themselves.
    path === "/api/sleep/sync" ||
    path === "/api/sleep/published" ||
    request.nextUrl.pathname === "/api/mobile/bootstrap" ||
    request.nextUrl.pathname === "/api/banners" ||
    request.nextUrl.pathname === "/api/release"
  )
    return NextResponse.next();
  if (hasSession) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // api/auth is Better Auth's own flow and does not go through the cookie gate.
    "/((?!api/auth|_next|icon|apple-icon|favicon.ico|.*\\..*).*)",
  ],
};
