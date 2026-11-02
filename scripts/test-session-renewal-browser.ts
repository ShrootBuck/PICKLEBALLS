// Standalone client lifecycle check. Server authorization is covered by
// tests/auth-session.test.ts using the real auth handler and a memory database.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";

const directory = await mkdtemp(`${tmpdir()}/pb-session-client-`);
const entry = `${directory}/entry.tsx`;
await Bun.write(
  entry,
  `
import { createRoot } from ${JSON.stringify(resolve("node_modules/react-dom/client.js"))};
import { createElement } from ${JSON.stringify(resolve("node_modules/react/index.js"))};
import { SessionRenewal } from ${JSON.stringify(resolve("components/auth/session-renewal.tsx"))};
createRoot(document.getElementById("root")).render(createElement(SessionRenewal));
`,
);
const build = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  define: {
    "process.env.NEXT_PUBLIC_APP_URL": "undefined",
    "process.env.NODE_ENV": '"production"',
  },
});
if (!build.success) throw new Error(build.logs.join("\n"));
const script = await build.outputs[0].text();
let due = true;
let refreshes = 0;
let reads = 0;
let fail = false;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/client.js")
      return new Response(script, {
        headers: { "content-type": "application/javascript" },
      });
    if (path === "/api/auth/get-session") {
      if (fail)
        return Response.json({ message: "Temporary failure" }, { status: 503 });
      const headers = new Headers({ "cache-control": "no-store" });
      if (request.method === "POST") {
        // Match the real Next/Better Call HTTP boundary, which rejects a
        // bodyless POST represented as a stream without a JSON content type.
        assert.match(
          request.headers.get("content-type") ?? "",
          /application\/json/,
        );
        assert.deepEqual(await request.json(), {});
        due = false;
        refreshes++;
        headers.set(
          "set-cookie",
          "renewed=yes; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000",
        );
      } else reads++;
      return Response.json(
        {
          user: { id: "test-user", name: "Test", email: "test@example.com" },
          session: {
            id: "test-session",
            userId: "test-user",
            expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(),
          },
          needsRefresh: due,
        },
        { headers },
      );
    }
    return new Response(
      '<div id="root"></div><input id="draft" value="Keep this draft"><script type="module" src="/client.js"></script>',
      { headers: { "content-type": "text/html" } },
    );
  },
});
const browser = await (process.argv.includes("--webkit")
  ? webkit
  : chromium
).launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install();
  const renewal = () =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/auth/get-session") &&
        response.request().method() === "POST",
    );
  const initial = renewal();
  await page.goto(server.url.href);
  await initial;
  await page.waitForFunction(() => document.cookie === "");
  assert.equal(refreshes, 1);
  assert.ok(
    (await context.cookies()).some(
      (cookie) =>
        cookie.name === "renewed" &&
        cookie.httpOnly &&
        cookie.expires > Date.now() / 1000 + 364 * 86400,
    ),
  );
  await page.locator("#draft").fill("My unfinished work");
  async function checkDraft() {
    assert.equal(
      await page.locator("#draft").inputValue(),
      "My unfinished work",
    );
  }

  due = true;
  const hourly = renewal();
  await page.clock.fastForward("01:00:00");
  await hourly;
  assert.equal(refreshes, 2);
  await checkDraft();

  // Failed refreshes preserve session state so the next hourly attempt runs.
  fail = true;
  const failed = page.waitForResponse((response) => response.status() === 503);
  await page.clock.fastForward("01:00:00");
  await failed;
  await checkDraft();
  fail = false;
  due = true;
  const retry = renewal();
  await page.clock.fastForward("01:00:00");
  await retry;
  assert.equal(refreshes, 3);

  due = true;
  await context.setOffline(true);
  const beforeOffline = reads;
  await page.clock.fastForward("01:00:00");
  assert.equal(reads, beforeOffline);
  await checkDraft();
  const reconnected = renewal();
  await context.setOffline(false);
  await reconnected;
  assert.equal(refreshes, 4);
  await checkDraft();
  assert.deepEqual(errors, []);
  console.log(
    "Actual SessionRenewal client: mount, hourly renewal, transient failure, offline/reconnect and draft preservation passed.",
  );
} finally {
  await browser.close();
  server.stop(true);
  await rm(directory, { recursive: true, force: true });
}
