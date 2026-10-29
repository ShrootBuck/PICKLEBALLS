import { afterEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("@/lib/analytics/server", () => ({
  analyticsConfig: () => ({ key: "public", host: "https://us.i.posthog.com" }),
}));
const { GET, POST } = await import("@/app/ingest/[[...path]]/route");
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
test("proxy sends to the vendor without leaking app cookies or authorization", async () => {
  let target = "";
  let forwarded: RequestInit | undefined;
  globalThis.fetch = mock(async (url, options) => {
    target = String(url);
    forwarded = options;
    return new Response("ok", {
      headers: { "set-cookie": "vendor=1", "content-type": "text/plain" },
    });
  }) as unknown as typeof fetch;
  const response = await POST(
    new Request("https://pickle-balls.com/ingest/i/v0/e/?ip=1", {
      method: "POST",
      headers: {
        cookie: "session=private",
        authorization: "Bearer private",
        "content-type": "application/json",
      },
      body: "{}",
    }),
  );
  expect(target).toBe("https://us.i.posthog.com/i/v0/e/?ip=1");
  const headers = new Headers(forwarded?.headers);
  expect(headers.has("cookie")).toBe(false);
  expect(headers.has("authorization")).toBe(false);
  expect(response.headers.has("set-cookie")).toBe(false);
  expect(await response.text()).toBe("ok");
});
test("remote config and replay scripts use the asset host", async () => {
  const urls: string[] = [];
  const origins: (string | null)[] = [];
  const referrers: (string | null)[] = [];
  globalThis.fetch = mock(async (url, options) => {
    urls.push(String(url));
    origins.push(new Headers(options?.headers).get("origin"));
    referrers.push(new Headers(options?.headers).get("referer"));
    return new Response("{}");
  }) as unknown as typeof fetch;
  await GET(
    new Request("https://pickle-balls.com/ingest/array/public/config.js", {
      headers: {
        referer: "https://pickle-balls.com/join/private?token=secret",
      },
    }),
  );
  await GET(
    new Request("https://pickle-balls.com/ingest/static/recorder.js", {
      headers: { origin: "https://pickle-balls.com" },
    }),
  );
  expect(urls).toEqual([
    "https://us-assets.i.posthog.com/array/public/config.js",
    "https://us-assets.i.posthog.com/static/recorder.js",
  ]);
  expect(origins).toEqual([
    "https://pickle-balls.com",
    "https://pickle-balls.com",
  ]);
  expect(referrers).toEqual([
    "https://pickle-balls.com/",
    "https://pickle-balls.com/",
  ]);
});
test("oversize requests and upstream failures are bounded", async () => {
  globalThis.fetch = mock(async () => {
    throw new Error("offline");
  }) as unknown as typeof fetch;
  expect(
    (
      await POST(
        new Request("https://pickle-balls.com/ingest/e/", {
          method: "POST",
          headers: { "content-length": "12000000" },
          body: "{}",
        }),
      )
    ).status,
  ).toBe(413);
  expect(
    (await GET(new Request("https://pickle-balls.com/ingest/flags/"))).status,
  ).toBe(502);
});
test("Support forwards only its public widget token, without app credentials", async () => {
  const requests: RequestInit[] = [];
  globalThis.fetch = mock(async (_url, options) => {
    requests.push(options ?? {});
    return Response.json({ count: 0, results: [] });
  }) as unknown as typeof fetch;
  const headers = {
    "x-conversations-token": "public-support-token",
    cookie: "app-session",
    authorization: "Bearer app-token",
  };
  await GET(
    new Request(
      "https://pickle-balls.com/ingest/api/conversations/v1/widget/tickets",
      { headers },
    ),
  );
  await GET(new Request("https://pickle-balls.com/ingest/flags", { headers }));
  expect(new Headers(requests[0].headers).get("x-conversations-token")).toBe(
    "public-support-token",
  );
  expect(new Headers(requests[0].headers).has("cookie")).toBe(false);
  expect(new Headers(requests[0].headers).has("authorization")).toBe(false);
  expect(new Headers(requests[1].headers).has("x-conversations-token")).toBe(
    false,
  );
});
