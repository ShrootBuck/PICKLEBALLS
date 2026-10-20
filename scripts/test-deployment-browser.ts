// Start with SOURCE_COMMIT=fixture-release-a bun run test:fixture.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import type { WebSocketRoute } from "playwright";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const browser = await launchFixtureBrowser();
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  await context.request.get("http://localhost:3318/login", { maxRedirects: 0 });
  const current = await (
    await context.request.get(`${app}/api/release`)
  ).json();
  assert.equal(
    current.release,
    "fixture-release-a",
    "Start the fixture with SOURCE_COMMIT=fixture-release-a",
  );
  const page = await context.newPage();
  let release = current.release;
  let socket: WebSocketRoute | undefined;
  let documents = 0;
  const navigations: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      request.resourceType() === "document" &&
      request.isNavigationRequest()
    ) {
      documents++;
      navigations.push(`${Date.now()}: ${request.url()}`);
    }
  });
  await page.route("**/api/release", (route) =>
    route.fulfill({ json: { release } }),
  );
  await page.routeWebSocket("**/api/realtime", (client) => {
    socket = client;
    const server = client.connectToServer();
    server.onMessage((message) => {
      const frame = JSON.parse(String(message));
      client.send(
        frame.type === "ready"
          ? JSON.stringify({ ...frame, release })
          : message,
      );
    });
  });
  await page.goto(app);
  await page.getByRole("button", { name: "Add task", exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
  assert.ok(socket);

  // A notification event should read the bell, without rereading the route,
  // first feed page, stopwatch or message inbox.
  const reads: string[] = [];
  const track = (request: import("playwright").Request) => {
    if (request.method() === "GET")
      reads.push(
        new URL(request.url()).pathname + new URL(request.url()).search,
      );
  };
  page.on("request", track);
  const bellRead = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/notifications",
  );
  await db.query("SELECT pg_notify('pickleballs_realtime', $1)", [
    JSON.stringify({
      scope: "user",
      id: "demo-you",
      event: { type: "refresh", resources: ["notifications"] },
    }),
  ]);
  await bellRead;
  await page.waitForTimeout(800);
  page.off("request", track);
  assert.equal(
    reads.some(
      (path) =>
        path.includes("_rsc=") ||
        /^\/api\/(feed|messages|work-sessions)/.test(path),
    ),
    false,
    reads.join("\n"),
  );

  await page.getByRole("button", { name: "Add task", exact: true }).click();
  const composer = page.locator('[data-slot="sheet-content"]');
  const title = `Across a release ${randomUUID().slice(0, 8)}`;
  await composer.getByLabel("What will you do?", { exact: true }).fill(title);
  const before = documents;
  release = "fixture-release-b";
  socket.send(JSON.stringify({ type: "ready", release }));
  await page.waitForTimeout(13_000);
  assert.equal(documents, before, "A release must not reload an open editor");
  assert.equal(
    await composer
      .getByLabel("What will you do?", { exact: true })
      .inputValue(),
    title,
  );
  await page.screenshot({
    path: `/private/tmp/pb-deployment-draft${process.argv.includes("--webkit") ? "-webkit" : ""}.png`,
  });

  // Closing an unfinished composer keeps an in-memory draft. It must still
  // block a deployment upgrade even though its input is no longer mounted.
  await composer.getByRole("button", { name: "Close", exact: true }).click();
  await composer.waitFor({ state: "hidden" });
  await page.waitForTimeout(13_000);
  assert.equal(documents, before, "A release must preserve closed drafts");
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  assert.equal(
    await composer
      .getByLabel("What will you do?", { exact: true })
      .inputValue(),
    title,
  );

  // Hold the actual POST in flight past the idle upgrade threshold. No write is
  // retried blindly, and no draft is dismissed before the response is received.
  let send: (() => void) | undefined;
  await page.route("**/api/commitments", async (route) => {
    if (route.request().method() === "POST")
      await new Promise<void>((resolve) => {
        send = resolve;
      });
    await route.continue();
  });
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/commitments" &&
      response.request().method() === "POST",
  );
  await composer
    .getByRole("button", { name: "Save task", exact: true })
    .click();
  await page.waitForTimeout(13_000);
  assert.equal(documents, before, "A release must wait for an active write");
  assert.ok(send);
  const upgraded = page.waitForResponse(
    (response) => response.request().resourceType() === "document",
    { timeout: 20_000 },
  );
  send();
  const response = await saved;
  assert.equal(response.status(), 201, await response.text());
  const { task } = await response.json();
  await composer.waitFor({ state: "hidden" });
  await upgraded;
  await page.locator(`#task-${task.id}`).waitFor();
  assert.equal(documents, before + 1);
  await page.waitForTimeout(13_000);
  assert.equal(
    documents,
    before + 1,
    `A bouncing release must not create a reload loop: ${navigations.join(", ")}; last upgrade=${await page.evaluate(() => sessionStorage.getItem("pb:last-upgrade"))}`,
  );
  assert.deepEqual(errors, []);
  await page.screenshot({
    path: `/private/tmp/pb-deployment-recovered${process.argv.includes("--webkit") ? "-webkit" : ""}.png`,
  });
  console.log(
    "Scoped notification read, open and closed draft protection, in-flight save, one safe upgrade, saved task recovery, and reload-loop limit passed.",
  );
} finally {
  await db.end();
  await browser.close();
}
