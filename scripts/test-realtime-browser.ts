// Run against disposable accounts: bun run test:fixture --video.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const app = "http://localhost:3317";
const timings: Record<string, number> = {};
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
try {
  const you = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const eddie = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const peer = await eddie.newPage();
  const errors: string[] = [];
  const sentFrames: { type: string }[] = [];
  const receivedFrames: { type: string }[] = [];
  const transportRequests: string[] = [];
  peer.on("websocket", (socket) => {
    if (!socket.url().endsWith("/api/realtime")) return;
    socket.on("framesent", ({ payload }) =>
      sentFrames.push(JSON.parse(String(payload))),
    );
    socket.on("framereceived", ({ payload }) =>
      receivedFrames.push(JSON.parse(String(payload))),
    );
  });
  peer.on("request", (request) => {
    if (
      request.resourceType() === "eventsource" ||
      new URL(request.url()).pathname.endsWith("/typing")
    )
      transportRequests.push(request.url());
  });
  peer.on("pageerror", (error) => errors.push(error.message));
  // Seed the browser-context cookies directly, then open the page under test.
  // Navigating away from the login landing page during its initial RSC refresh
  // creates unrelated WebKit development-overlay errors.
  await you.request.get("http://localhost:3318/login", { maxRedirects: 0 });
  await eddie.request.get("http://localhost:3318/login?user=eddie", {
    maxRedirects: 0,
  });
  // New posts awaiting this member’s verdict appear in the review queue.
  await peer.goto(`${app}/squad`);
  await peer
    .getByRole("region", { name: "Proofs needing your verdict" })
    .waitFor();
  await peer.waitForLoadState("networkidle");
  assert.ok(receivedFrames.some((frame) => frame.type === "ready"));
  const note = `A live check-in ${randomUUID().slice(0, 8)}`;
  const since = Date.now();
  const checkIn = await you.request.post(`${app}/api/mood`, {
    headers: { origin: app },
    data: { valence: -40, journal: note },
  });
  assert.equal(checkIn.status(), 200);
  await peer.getByText(note, { exact: true }).waitFor({ timeout: 5000 });
  timings.feed = Date.now() - since;
  const notification = `Live worker notification ${randomUUID().slice(0, 8)}`;
  await db.query(
    'INSERT INTO "Notification" (id,"recipientId","actorId","circleId",kind,title,body) VALUES ($1,$2,$3,$4,\'REPLY_POSTED\',$5,$6)',
    [
      randomUUID(),
      "demo-eddie",
      "demo-you",
      "demo-circle",
      notification,
      "Realtime fixture",
    ],
  );
  await peer.getByRole("button", { name: /\d+ unread notifications/ }).click();
  await peer
    .getByText(notification, { exact: true })
    .waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
  assert.deepEqual(transportRequests, [], "No SSE or HTTP typing traffic");
  assert.ok(receivedFrames.some((frame) => frame.type === "refresh"));
  assert.ok(sentFrames.length > 0);
  assert.ok(sentFrames.every((frame) => frame.type === "presence"));
  console.log(
    `WebSocket browser checks passed: review queue and worker notifications. Latency (ms): ${JSON.stringify(timings)}`,
  );
} finally {
  await db.end();
  await browser.close();
}
