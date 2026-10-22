import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import sharp from "sharp";
import type { DirectInboxItem, DirectThread } from "@/lib/direct-message-types";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const browser = await launchFixtureBrowser();
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
try {
  await db.query(
    'DELETE FROM "DirectConversation" WHERE "userAId" = $1 AND "userBId" = $1',
    ["demo-you"],
  );
  const you = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const otherDevice = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const eddie = await browser.newContext();
  for (const context of [you, otherDevice])
    await context.request.get("http://localhost:3318/login");
  await eddie.request.get("http://localhost:3318/login?user=eddie");
  you.setDefaultTimeout(20_000);
  otherDevice.setDefaultTimeout(20_000);
  const page = await you.newPage();
  const device = await otherDevice.newPage();
  const errors: string[] = [];
  for (const tab of [page, device])
    tab.on("pageerror", (error) => errors.push(error.message));
  console.log("Opening notes");
  await page.goto(`${app}/messages`);
  const directory = page.getByRole("navigation", {
    name: "Conversations",
    exact: true,
  });
  const search = page.getByRole("textbox", { name: "Search conversations" });
  await search.fill("notes");
  await directory.getByRole("link", { name: /Notes to self/ }).click();
  const region = page.getByRole("region", {
    name: "Conversation with Notes to self",
  });
  await region.getByText("Just for you", { exact: true }).waitFor();
  assert.equal(await region.locator('a[href^="/members/"]').count(), 0);
  const id = new URL(page.url()).searchParams.get("chat");
  assert.ok(id);
  const endpoint = `${app}/api/messages/${id}`;
  const getThread = async () =>
    (await (await you.request.get(endpoint)).json()) as DirectThread;
  const originalIds = new Set((await getThread()).messages.map((m) => m.id));
  await device.goto(`${app}/messages?chat=${id}`);
  await device
    .getByRole("region", { name: "Conversation with Notes to self" })
    .waitFor();
  const composer = page.getByRole("textbox", { name: "Message Notes to self" });
  const note = "Idea: build a small physics simulation this weekend.";
  console.log("Sending first note");
  await composer.fill(note);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await region
    .locator(".dm-receipt")
    .getByText("Saved", { exact: true })
    .waitFor();
  await device
    .locator('[data-slot="bubble-content"]')
    .filter({ hasText: note })
    .first()
    .waitFor();
  console.log("Checking draft persistence");
  await search.fill("");
  // A saved draft stays attached to this conversation when navigating away.
  await composer.fill("Remember to sketch the first prototype.");
  await directory.getByRole("link", { name: /Eddie/ }).click();
  await page.getByRole("region", { name: "Conversation with Eddie" }).waitFor();
  await directory.getByRole("link", { name: /Notes to self/ }).click();
  await composer.waitFor();
  assert.equal(
    await composer.inputValue(),
    "Remember to sketch the first prototype.",
  );
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await region
    .locator('[data-slot="bubble-content"]')
    .filter({ hasText: "Remember to sketch" })
    .waitFor();
  console.log("Uploading private image");
  const image = await sharp({
    create: { width: 600, height: 360, channels: 3, background: "#24565c" },
  })
    .png()
    .toBuffer();
  await page.locator('input[type="file"]').setInputFiles({
    name: "prototype.png",
    mimeType: "image/png",
    buffer: image,
  });
  await composer.fill("A place to keep references, too.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await region
    .locator('[data-message-id]:not([data-message-id^="pending-"])')
    .filter({ hasText: "A place to keep references, too." })
    .locator("img")
    .first()
    .waitFor();
  const thread = await getThread();
  const attachment = thread.messages.find(
    (m) => m.mediaIds.length && !originalIds.has(m.id),
  );
  assert.ok(attachment);
  assert.equal(
    (
      await you.request.get(`${app}/api/media/${attachment.mediaIds[0]}`)
    ).status(),
    200,
  );
  assert.equal(
    (
      await eddie.request.get(`${app}/api/media/${attachment.mediaIds[0]}`)
    ).status(),
    404,
  );
  assert.equal((await eddie.request.get(endpoint)).status(), 404);
  assert.equal(
    (
      await eddie.request.post(endpoint, {
        headers: { origin: app },
        data: { clientId: randomUUID(), body: "intrusion" },
      })
    ).status(),
    404,
  );
  const inbox = (await (await you.request.get(`${app}/api/messages`)).json())
    .conversations as DirectInboxItem[];
  assert.equal(inbox.find((chat) => chat.id === id)?.unread, 0);
  assert.equal(
    (
      await db.query(
        'SELECT count(*)::int AS n FROM "MessagePushDelivery" d JOIN "DirectMessage" m ON m.id = d."messageId" WHERE m."conversationId" = $1',
        [id],
      )
    ).rows[0].n,
    0,
  );
  await region
    .locator(".dm-receipt")
    .getByText("Saved", { exact: true })
    .waitFor();
  await page.screenshot({
    path: `/private/tmp/pb-notes-${engine}-desktop.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await region.waitFor();
  await page.screenshot({
    path: `/private/tmp/pb-notes-${engine}-mobile.png`,
    fullPage: true,
  });
  await page.getByRole("link", { name: "Back to messages" }).click();
  await directory.getByRole("link", { name: /Notes to self/ }).waitFor();
  await page.screenshot({
    path: `/private/tmp/pb-notes-${engine}-mobile-inbox.png`,
    fullPage: true,
  });
  await directory.getByRole("link", { name: /Notes to self/ }).click();
  await page.setViewportSize({ width: 320, height: 740 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    `Passed ${engine}: self-chat discovery, send, cross-session realtime, drafts, private image upload, outsider denial, no unread/push, and desktop/mobile layouts.`,
  );
} finally {
  await db.end();
  await browser.close();
}
