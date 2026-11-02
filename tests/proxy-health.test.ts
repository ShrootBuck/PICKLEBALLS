import { expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

test("the privacy page is public without opening nested private routes", () => {
  expect(
    proxy(new NextRequest("https://pickle-balls.com/privacy")).headers.get(
      "x-middleware-next",
    ),
  ).toBe("1");
  expect(
    proxy(new NextRequest("https://pickle-balls.com/privacy/private")).status,
  ).toBe(307);
});

test("container health checks pass the login gate without exposing other APIs", () => {
  const health = proxy(new NextRequest("https://pickle-balls.com/api/health"));
  expect(health.headers.get("x-middleware-next")).toBe("1");
  for (const path of ["/api/media", "/api/health/private"]) {
    expect(
      proxy(new NextRequest(`https://pickle-balls.com${path}`)).status,
    ).toBe(401);
  }
});

test("public banners pass the login gate while banner management stays protected", () => {
  expect(
    proxy(new NextRequest("https://pickle-balls.com/api/banners")).headers.get(
      "x-middleware-next",
    ),
  ).toBe("1");
  for (const path of [
    "/api/banners/private",
    "/api/superadmin/banners",
    "/api/superadmin/banners/example",
  ])
    expect(
      proxy(new NextRequest(`https://pickle-balls.com${path}`)).status,
    ).toBe(401);
});
