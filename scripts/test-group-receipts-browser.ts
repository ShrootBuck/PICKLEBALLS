import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import type { BrowserContext } from "playwright";
import type {
  DirectMessageItem,
  DirectThread,
} from "@/lib/direct-message-types";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const browser = await launchFixtureBrowser();
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
const extraIds = Array.from({ length: 4 }, () => `receipt-${randomUUID()}`);
const circleId = `receipt-circle-${randomUUID()}`;
await db.connect();
try {
  await db.query(
    'INSERT INTO "Circle" (id, slug, name, "updatedAt") VALUES ($1, $1, $2, now())',
    [circleId, "After school"],
  );
  for (const user of ["you", "eddie", "sam", "jules"]) {
    await db.query(
      'INSERT INTO "Membership" ("userId", "circleId") VALUES ($1, $2)',
      [`demo-${user}`, circleId],
    );
  }
  const contexts: BrowserContext[] = [];
  for (const user of ["you", "eddie", "sam", "jules"]) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      serviceWorkers: "block",
    });
    await context.request.get(`http://localhost:3318/login?user=${user}`);
    await context.addCookies([
      { name: "pb_active_circle", value: circleId, url: app },
    ]);
    contexts.push(context);
  }
  const [you, eddie, sam, jules] = contexts;
  const inbox = await (await you.request.get(`${app}/api/messages`)).json();
  const group = inbox.conversations.find(
    (chat: { kind: string }) => chat.kind === "group",
  );
  assert.ok(group);
  const endpoint = `${app}/api/messages/${group.id}`;
  const send = async (context: BrowserContext, body: string) => {
    const response = await context.request.post(endpoint, {
      headers: { origin: app },
      data: { body, clientId: randomUUID() },
    });
    assert.equal(response.status(), 201);
    return (await response.json()).message as DirectMessageItem;
  };
  const read = async (context: BrowserContext, through: number) => {
    const response = await context.request.patch(endpoint, {
      headers: { origin: app },
      data: { through },
    });
    assert.equal(response.status(), 200);
  };
  const first = await send(
    eddie,
    "Library after school? I can grab the big table.",
  );
  await send(you, "I'm in. Let's finish the physics problem set first.");
  const middle = await send(
    sam,
    "I'll bring my notes. The last two problems are brutal.",
  );
  const last = await send(you, "Perfect, see you all at 4! Bring snacks too.");
  await read(eddie, first.sequence);
  await read(sam, middle.sequence);
  await read(jules, middle.sequence);
  const page = await you.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${app}/messages?chat=${group.id}`);
  const row = (id: string) => page.locator(`[data-message-id="${id}"]`);
  await row(first.id)
    .getByRole("button", { name: "Read up to here by Eddie", exact: true })
    .waitFor();
  await row(middle.id)
    .getByRole("button", {
      name: "Read up to here by Jules and Sam",
      exact: true,
    })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: /Read up to here by .*You/ })
      .count(),
    0,
  );
  await page.screenshot({
    path: `/private/tmp/pb-group-receipts-${engine}-positions-desktop.png`,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: `/private/tmp/pb-group-receipts-${engine}-positions-mobile.png`,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.waitForFunction(
    () => document.querySelector('[data-realtime-connection="live"]') !== null,
  );
  let recoveryGets = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && request.url().startsWith(endpoint))
      recoveryGets++;
  });
  await read(eddie, last.sequence);
  await row(last.id)
    .getByRole("button", { name: "Read up to here by Eddie", exact: true })
    .waitFor();
  assert.equal(await row(first.id).locator(".dm-group-receipts").count(), 0);
  assert.equal(
    recoveryGets,
    0,
    "receipt-only changes should arrive over the socket",
  );
  await read(eddie, first.sequence);
  const thread: DirectThread = await (await you.request.get(endpoint)).json();
  assert.equal(
    thread.groupReaders?.find((reader) => reader.person.id === "demo-eddie")
      ?.readThrough,
    last.sequence,
  );

  await you.setOffline(true);
  await read(sam, last.sequence);
  await you.setOffline(false);
  await row(last.id)
    .getByRole("button", {
      name: "Read up to here by Eddie and Sam",
      exact: true,
    })
    .waitFor();

  // A real focused peer window advances its receipt when messages become visible.
  const peer = await jules.newPage();
  peer.on("pageerror", (error) => errors.push(error.message));
  await peer.goto(`${app}/messages?chat=${group.id}`);
  await peer.bringToFront();
  await row(last.id)
    .getByRole("button", {
      name: "Read up to here by Eddie, Jules, and Sam",
      exact: true,
    })
    .waitFor();
  await peer.close();

  const newest = await send(you, "Update: second floor, by the windows.");
  await row(newest.id).waitFor();
  assert.equal(
    await row(newest.id).locator(".dm-group-receipts").count(),
    0,
    "unopened chats must not advance read receipts",
  );

  // Exercise overflow and long names with disposable circle members.
  const names = ["Alex", "Maya", "Noah", "Taylor With A Longer Name"];
  for (const [index, id] of extraIds.entries()) {
    await db.query(
      'INSERT INTO "User" (id, email, name, initials, "updatedAt") VALUES ($1, $2, $3, $4, now())',
      [id, `${id}@example.invalid`, names[index], names[index][0]],
    );
    await db.query(
      'INSERT INTO "Membership" ("userId", "circleId", "groupReadThrough") VALUES ($1, $2, $3)',
      [id, group.group.id, last.sequence],
    );
  }
  const receipt = row(last.id).getByRole("button", {
    name: /^Read up to here by /,
  });
  await receipt.getByText("+2", { exact: true }).waitFor();
  await page.bringToFront();
  await page.screenshot({
    path: `/private/tmp/pb-group-receipts-${engine}-desktop.png`,
    animations: "disabled",
  });
  await receipt.click();
  await page
    .getByRole("heading", { name: "Read up to here", exact: true })
    .waitFor();
  await page
    .locator('[data-slot="popover-content"]')
    .getByText(names[3], { exact: true })
    .waitFor();
  assert.equal(
    await page.locator('[data-slot="popover-content"] li').count(),
    7,
  );
  await page.keyboard.press("Escape");
  await page
    .locator('[data-slot="popover-content"]')
    .waitFor({ state: "detached" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: `/private/tmp/pb-group-receipts-${engine}-mobile.png`,
    animations: "disabled",
  });
  await receipt.click();
  await page
    .locator('[data-slot="popover-content"]')
    .getByText(names[3], { exact: true })
    .waitFor();
  await page.screenshot({
    path: `/private/tmp/pb-group-receipts-${engine}-names.png`,
    animations: "disabled",
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.keyboard.press("Escape");
  // Deleted messages retain a tombstone, so the boundary still has a home.
  assert.equal(
    (
      await you.request.delete(`${endpoint}/${last.id}`, {
        headers: { origin: app },
      })
    ).status(),
    200,
  );
  await row(last.id).getByText("Message deleted", { exact: true }).waitFor();
  await receipt.getByText("+2", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    `${engine}: group read positions, realtime-only updates, reconnect, focused reads, overflow, names, mobile layout, and deleted boundaries passed.`,
  );
} finally {
  await db.query('DELETE FROM "Circle" WHERE id = $1', [circleId]);
  await db.query('DELETE FROM "User" WHERE id = ANY($1::text[])', [extraIds]);
  await db.end();
  await browser.close();
}
