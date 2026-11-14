import { expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

test("Expo serves public pages and direct links while APIs enforce authentication", () => {
  for (const path of [
    "/",
    "/privacy",
    "/privacy/private",
    "/sign-in",
    "/join/invite",
    "/posts/proof/example",
  ]) {
    expect(
      proxy(new NextRequest(`https://pickle-balls.com${path}`)).headers.get(
        "x-middleware-rewrite",
      ),
    ).toBe("https://pickle-balls.com/expo/index.html");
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
});
