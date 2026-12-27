import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import { refreshEvent } from "../lib/app-refresh";
import { latestScreenTimeWeek, screenTimeWeekLabel } from "../lib/screen-time";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const output = "/private/tmp/pb-screen-time-reminder";
await mkdir(output, { recursive: true });
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const circleId = "demo-circle";
const userId = "demo-you";
const timeZone = (
  await db.query('SELECT "timeZone" FROM "Circle" WHERE id = $1', [circleId])
).rows[0].timeZone;
const week = latestScreenTimeWeek(timeZone);
const saved = (
  await db.query(
    'SELECT * FROM "ScreenTimeSubmission" WHERE "userId" = $1 AND "circleId" = $2 AND "weekStart" = $3',
    [userId, circleId, week],
  )
).rows[0];
assert(saved, "Start a fresh browser fixture with a submitted current week.");
const browser = await launchFixtureBrowser();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const banner = page.locator('[data-slot="screen-time-reminder"]');
async function ready() {
  await page.locator("#main h1").waitFor();
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
}
try {
  await context.request.get("http://localhost:3318/login", { maxRedirects: 0 });
  await page.goto(`${origin}/screen-time`);
  await ready();
  assert.equal(
    await banner.count(),
    0,
    "Accepted current week hides the reminder.",
  );
  await page.getByTitle("View screenshot").first().waitFor();
  const { rows } = await db.query(
    'SELECT "mediaId" FROM "ScreenTimeReading" WHERE id = $1',
    [saved.readingId],
  );
  const screenshot = await context.request.get(
    `${origin}/api/media/${rows[0].mediaId}`,
  );
  assert.equal(screenshot.status(), 200);
  await page.screenshot({ path: `${output}/leaderboard-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: `${output}/leaderboard-mobile.png`,
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  // The submission shares its post's id and goes with it.
  await db.query('DELETE FROM "Post" WHERE id = $1', [saved.id]);
  await banner.waitFor();
  assert((await banner.innerText()).includes(screenTimeWeekLabel(week)));
  assert.deepEqual(
    await banner.getByRole("button").allInnerTexts(),
    ["Post screen time"],
    "There is no dismiss button.",
  );
  // Previous weeks and other members' reports must not satisfy this reminder.
  assert(
    (
      await db.query(
        'SELECT count(*) FROM "ScreenTimeSubmission" WHERE "circleId" = $1',
        [circleId],
      )
    ).rows[0].count > 0,
  );

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    await page.locator('[data-slot="app-scroll"]').evaluate((node) => {
      node.scrollTop = 0;
    });
    const before = await banner.boundingBox();
    assert(before);
    const sizes = await page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      banner: document.querySelector('[data-slot="screen-time-reminder"]')
        ?.scrollWidth,
      width: document.querySelector('[data-slot="screen-time-reminder"]')
        ?.clientWidth,
    }));
    assert(sizes.document <= sizes.viewport);
    assert(sizes.banner && sizes.width && sizes.banner <= sizes.width + 1);
    await page.screenshot({
      path: `${output}/${width === 1440 ? "desktop" : `mobile-${width}`}.png`,
    });
    await page.locator('[data-slot="app-scroll"]').evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    assert.equal(
      (await banner.boundingBox())?.y,
      before.y,
      "Reminder stays pinned while content scrolls.",
    );
    await banner.getByRole("button", { name: "Post screen time" }).click();
    const sheet = page.getByRole("dialog", { name: "Post screen time" });
    await sheet.waitFor();
    await page.screenshot({ path: `${output}/picker-${width}.png` });
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
  }
  // The composer's screen time step needs only the screenshot.
  await page.setViewportSize({ width: 390, height: 844 });
  await banner.getByRole("button", { name: "Post screen time" }).click();
  const picker = page.getByRole("dialog", { name: "Post screen time" });
  const post = picker.getByRole("button", { name: "Post screenshot" });
  const input = picker.locator('input[type="file"]');
  assert(await post.isDisabled(), "A screenshot is required.");
  assert.equal(await picker.getByRole("checkbox").count(), 0);
  await input.setInputFiles({
    name: "report.png",
    mimeType: "image/png",
    buffer: Buffer.from("Unvalidated screenshot"),
  });
  assert(await post.isEnabled());
  await page.screenshot({ path: `${output}/picker-selected-390.png` });
  assert(
    await banner.isVisible(),
    "Choosing a file does not clear the reminder.",
  );
  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "detached" });

  // Navigate away while missing. An accepted upload's refresh must update the
  // shared shell even when the active page does not display screen time.
  await page.getByRole("link", { name: "History", exact: true }).click();
  await page.waitForURL(`${origin}/history`);
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  await banner.waitFor();
  const accepted = await context.request.post(`${origin}/api/screen-time`, {
    headers: { origin },
    data: { readingId: saved.readingId, circleId },
  });
  assert(accepted.ok(), await accepted.text());
  await page.evaluate((eventName) => {
    window.dispatchEvent(
      new CustomEvent(eventName, {
        detail: { type: "refresh", resources: ["screen-time"] },
      }),
    );
  }, refreshEvent);
  await banner.waitFor({ state: "detached" });
  await page.reload();
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  assert.equal(await banner.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Screen time reminder: scoped missing week, pinned responsive layouts, upload anchor, selection, acceptance and shared-shell refresh passed.",
  );
  console.log(`Renders: ${output}`);
} finally {
  // Restore the seeded submission if any assertion failed before acceptance.
  const restored = await db.query(
    'SELECT 1 FROM "ScreenTimeSubmission" WHERE "userId" = $1 AND "circleId" = $2 AND "weekStart" = $3',
    [userId, circleId, week],
  );
  if (!restored.rowCount)
    await db.query(
      `WITH post AS (
         INSERT INTO "Post" (id, kind, "circleId", "authorId", "mediaIds", "requiredApprovals")
         SELECT $1, 'SCREEN_TIME', $2, $3, ARRAY[r."mediaId"], 2
         FROM "ScreenTimeReading" r WHERE r.id = $5
         RETURNING id
       )
       INSERT INTO "ScreenTimeSubmission" (id, "userId", "circleId", "weekStart", "readingId", "updatedAt")
       SELECT id, $3, $2, $4, $5, now() FROM post`,
      [saved.id, circleId, userId, week, saved.readingId],
    );
  await browser.close();
  await db.end();
}
