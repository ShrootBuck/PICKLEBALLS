import { analyticsConfig } from "@/lib/analytics/server";
import { DomainError } from "@/lib/errors";
import { readBoundedBody } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function proxyPostHog(request: Request) {
  const config = analyticsConfig();
  if (!config) return new Response(null, { status: 404 });
  const incoming = new URL(request.url);
  const path = incoming.pathname.slice("/ingest".length) || "/";
  // Fixed vendor hosts only. Never forward app sessions, bearer credentials, or Set-Cookie.
  const host = new URL(config.host);
  if (
    host.protocol !== "https:" ||
    !["us.i.posthog.com", "eu.i.posthog.com"].includes(host.hostname)
  )
    return new Response(null, { status: 503 });
  if (/^\/(static|array)\//.test(path))
    host.hostname = host.hostname.replace(".i.", "-assets.i.");
  host.pathname = path;
  host.search = incoming.search;
  const headers = new Headers();
  for (const name of [
    "content-type",
    "content-encoding",
    "user-agent",
    "accept",
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // The Support SDK uses a public widget token, independent of app credentials.
  if (path.startsWith("/api/conversations/v1/widget/")) {
    const token = request.headers.get("x-conversations-token");
    if (token && token.length <= 500)
      headers.set("x-conversations-token", token);
  }
  // Remote config checks the browser origin against the replay domain allowlist.
  // Asset GETs usually supply Referer rather than Origin. Forward just its origin,
  // never page paths, query strings, app cookies, or credentials.
  const browserOrigin =
    request.headers.get("origin") ?? request.headers.get("referer");
  if (browserOrigin) {
    try {
      const origin = new URL(browserOrigin);
      if (["https:", "http:"].includes(origin.protocol)) {
        headers.set("origin", origin.origin);
        headers.set("referer", `${origin.origin}/`);
      }
    } catch {
      /* Invalid origin metadata cannot prevent event ingestion. */
    }
  }
  const ip = request.headers.get("x-forwarded-for");
  if (ip) headers.set("x-forwarded-for", ip);
  try {
    const body =
      request.method === "POST"
        ? await readBoundedBody(request, 10 * 1024 * 1024)
        : undefined;
    const response = await fetch(host, {
      method: request.method,
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    const outgoing = new Headers({ "cache-control": "no-store" });
    const contentType = response.headers.get("content-type");
    if (contentType) outgoing.set("content-type", contentType);
    return new Response(response.body, {
      status: response.status,
      headers: outgoing,
    });
  } catch (error) {
    return new Response(null, {
      status: error instanceof DomainError ? error.status : 502,
    });
  }
}
export const GET = proxyPostHog;
export const POST = proxyPostHog;
