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
  await db.query('DELETE FROM "ScreenTimeSubmission" WHERE id = $1', [
    saved.id,
  ]);
  await banner.waitFor();
  assert((await banner.innerText()).includes(screenTimeWeekLabel(week)));
  assert.equal(
    await banner.getByRole("button").count(),
    0,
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
    await banner.getByRole("link", { name: "Upload screen time" }).click();
    await page.waitForURL(`${origin}/screen-time#upload`);
    const upload = await page.locator("#upload").boundingBox();
    assert(
      upload && upload.y >= before.y + before.height - 1,
      `Upload anchor clears the banner at ${width}px: ${JSON.stringify({ before, upload, banner: await banner.boundingBox() })}`,
    );
    await page.screenshot({ path: `${output}/picker-${width}.png` });
  }
  const picker = page.locator("#upload");
  const consent = picker.getByRole("checkbox");
  const post = picker.getByRole("button", { name: "Post screenshot" });
  const input = picker.locator('input[type="file"]');
  await consent.check();
  assert(await post.isDisabled(), "Consent alone cannot submit.");
  const screenshot = {
    name: "report.png",
    mimeType: "image/png",
    buffer: Buffer.from("Unvalidated screenshot"),
  };
  await input.setInputFiles(screenshot);
  assert(await consent.isChecked(), "First selection keeps consent.");
  assert(await post.isEnabled());
  await page.setViewportSize({ width: 390, height: 844 });
  await picker.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${output}/picker-selected-390.png` });
  await input.setInputFiles({ ...screenshot, name: "replacement.png" });
  assert(!(await consent.isChecked()), "A replacement needs fresh consent.");
  assert(await post.isDisabled());
  await consent.check();
  assert(await post.isEnabled(), "Consent also works after selection.");
  assert(
    await banner.isVisible(),
    "Choosing a file does not clear the reminder.",
  );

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
  await db.query(
    'INSERT INTO "ScreenTimeSubmission" (id, "userId", "circleId", "weekStart", "readingId", "submittedAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT ("userId", "circleId", "weekStart") DO NOTHING',
    [
      saved.id,
      saved.userId,
      saved.circleId,
      saved.weekStart,
      saved.readingId,
      saved.submittedAt,
      saved.updatedAt,
    ],
  );
  await browser.close();
  await db.end();
}
