import { expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

test("public pages are open while private pages and APIs require a session", () => {
  for (const path of [
    "/",
    "/privacy",
    "/changelog",
    "/demo",
    "/demo/posts/physics-problem-set",
  ])
    expect(
      proxy(new NextRequest(`https://pickle-balls.com${path}`)).headers.get(
        "x-middleware-next",
      ),
    ).toBe("1");
  for (const path of [
    "/privacy/private",
    "/demolition",
    "/posts/proof/example",
    "/feed",
  ]) {
    const response = proxy(new NextRequest(`https://pickle-balls.com${path}`));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://pickle-balls.com/sign-in",
    );
  }
  for (const path of [
    "/api/media",
    "/api/health/private",
    "/api/banners/private",
    "/api/superadmin/banners",
  ])
    expect(
      proxy(new NextRequest(`https://pickle-balls.com${path}`)).status,
    ).toBe(401);
});

test("health, bootstrap and public announcements stay accessible", () => {
  for (const path of ["/api/health", "/api/mobile/bootstrap", "/api/banners"])
    expect(
      proxy(new NextRequest(`https://pickle-balls.com${path}`)).headers.get(
        "x-middleware-next",
      ),
    ).toBe("1");
});

test("retired features reject requests from old sessions", () => {
  for (const path of [
    "/api/messages",
    "/api/messages/example",
    "/api/bucket-list",
    "/api/bucket-list/example",
  ])
    expect(
      proxy(
        new NextRequest(`https://pickle-balls.com${path}`, {
          headers: { cookie: "pickle-balls.session_token=old-session" },
        }),
      ).status,
    ).toBe(410);
  for (const path of [
    "/messages",
    "/messages?chat=example",
    "/bucket-list",
    "/bucket-list/example",
  ]) {
    const response = proxy(
      new NextRequest(`https://pickle-balls.com${path}`, {
        headers: { cookie: "pickle-balls.session_token=old-session" },
      }),
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://pickle-balls.com/");
  }
});
