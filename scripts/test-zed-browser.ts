import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { zedPerson, zedUserId } from "../lib/zed";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

Object.assign(process.env, fixtureEnvironment);
const { getPrisma } = await import("../lib/prisma");
const db = getPrisma();
const app = "http://localhost:3317";
const output = "/private/tmp/pb-zed";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const peer = await browser.newContext({ serviceWorkers: "block" });
  await context.request.get("http://localhost:3318/login");
  await peer.request.get("http://localhost:3318/login?user=eddie");
  const page = await context.newPage();
  const peerPage = await peer.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const chat = await db.directConversation.upsert({
    where: { circleId: "demo-circle" },
    create: { circleId: "demo-circle" },
    update: {},
  });
  await page.goto(`${app}/messages?chat=${chat.id}`);
  await peerPage.goto(`${app}/messages?chat=${chat.id}`);
  const input = page.locator("textarea.dm-textarea");
  await input.fill("Hey @Ze");
  const option = page.getByRole("option", { name: "Zed", exact: true });
  await option.waitFor();
  await option.getByText("AI", { exact: true }).waitFor();
  await input.press("Enter");
  assert.equal(await input.inputValue(), "Hey @Zed ");
  await input.press("End");
  await input.pressSequentially(
    "help us plan a productive evening without overdoing it.",
  );
  const sent = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/messages/${chat.id}`) &&
      response.request().method() === "POST",
  );
  await input.press("Enter");
  const response = await sent;
  assert.equal(response.status(), 201);
  const { message: request } = await response.json();
  assert.equal(request.zedReply.status, "FAILED"); // No external AI credentials in fixtures.
  const requestRow = page.locator(`[data-message-id="${request.id}"]`);
  await requestRow
    .getByText("Zed is unavailable right now.", { exact: false })
    .waitFor();
  assert.equal(
    await requestRow.locator(".mention-link").getAttribute("href"),
    null,
  );

  // Exercise real revision delivery, using deterministic AI fixture output.
  await db.$transaction(async (tx) => {
    await tx.zedReply.update({
      where: { messageId: request.id },
      data: { status: "RUNNING", errorCode: null },
    });
    const next = await tx.directConversation.update({
      where: { id: chat.id },
      data: { revision: { increment: 1 } },
    });
    await tx.directMessage.update({
      where: { id: request.id },
      data: { revision: next.revision },
    });
  });
  await requestRow.getByText("Zed is thinking...", { exact: true }).waitFor();
  await peerPage.getByText("Zed is thinking...", { exact: true }).waitFor();
  await page.screenshot({ path: `${output}/thinking-desktop.png` });
  await db.user.upsert({
    where: { id: zedUserId },
    create: { ...zedPerson, email: "zed@assistant.pickle-balls.invalid" },
    update: {},
  });
  const reply = await db.$transaction(async (tx) => {
    const next = await tx.directConversation.update({
      where: { id: chat.id },
      data: {
        sequence: { increment: 1 },
        revision: { increment: 1 },
        lastMessageAt: new Date(),
      },
    });
    const message = await tx.directMessage.create({
      data: {
        conversationId: chat.id,
        senderId: zedUserId,
        clientId: randomUUID(),
        sequence: next.sequence,
        revision: next.revision,
        replyToId: request.id,
        body: "Keep it simple: pick one task each, do a focused 30-minute sprint, then check back here.\n\nStart with whatever is due soonest. Leave room for dinner and a break. A productive evening doesn't need a cinematic training montage.",
      },
    });
    await tx.zedReply.update({
      where: { messageId: request.id },
      data: { status: "SUCCEEDED" },
    });
    const updated = await tx.directConversation.update({
      where: { id: chat.id },
      data: { revision: { increment: 1 } },
    });
    await tx.directMessage.update({
      where: { id: request.id },
      data: { revision: updated.revision },
    });
    return message;
  });
  const replyRow = page.locator(`[data-message-id="${reply.id}"]`);
  await replyRow.getByText("AI", { exact: true }).waitFor();
  await peerPage.locator(`[data-message-id="${reply.id}"]`).waitFor();
  await requestRow
    .getByText("Zed is thinking...", { exact: true })
    .waitFor({ state: "hidden" });
  await replyRow.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${output}/desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await replyRow.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${output}/mobile.png` });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await input.fill("@Ze");
  await option.waitFor();
  await page.screenshot({ path: `${output}/mention-mobile.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: `${output}/mention-desktop.png` });
  await input.fill("");
  await page.reload();
  await replyRow.waitFor();
  assert.equal(await replyRow.count(), 1);
  // Ordinary replies to Zed stay ordinary, and all participants can react.
  const followup = await peer.request.post(`${app}/api/messages/${chat.id}`, {
    headers: { origin: app },
    data: { body: "Thanks!", replyToId: reply.id, clientId: randomUUID() },
  });
  assert.equal(followup.status(), 201);
  assert.equal((await followup.json()).message.zedReply, null);
  const reaction = await peer.request.put(
    `${app}/api/messages/${chat.id}/${reply.id}`,
    { headers: { origin: app }, data: { emoji: "🔥" } },
  );
  assert.equal(reaction.status(), 200);
  assert.deepEqual(errors, []);
  console.log(
    `Zed group picker, failure/pending/success states, two-user realtime, reactions, reload and mobile layout passed. Renders: ${output}`,
  );
} finally {
  await browser.close();
  await db.$disconnect();
}
