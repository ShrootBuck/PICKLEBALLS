import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

// Defense in depth: per-route `requirePageMembership` / `getRequestMembership`
// is still the source of truth. This just fails closed before routing when a
// future route forgets its check — no session cookie, no dashboard.
const SESSION_COOKIES = [
  "__Secure-pickle-balls.session_token",
  "pickle-balls.session_token",
];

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
  // `/` is the public landing page for logged-out visitors; the dashboard
  // layout and Today page branch on the session themselves.
  if (
    request.nextUrl.pathname === "/" ||
    path === "/demo" ||
    path === "/sign-in" ||
    path === "/sign-up" ||
    path === "/support" ||
    path.startsWith("/join/") ||
    request.nextUrl.pathname === "/privacy" ||
    request.nextUrl.pathname === "/ingest" ||
    request.nextUrl.pathname.startsWith("/ingest/") ||
    request.nextUrl.pathname === "/help" ||
    request.nextUrl.pathname === "/api/health" ||
    request.nextUrl.pathname === "/api/mobile/bootstrap" ||
    request.nextUrl.pathname === "/api/banners" ||
    request.nextUrl.pathname === "/api/release"
  )
    return NextResponse.next();
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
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
