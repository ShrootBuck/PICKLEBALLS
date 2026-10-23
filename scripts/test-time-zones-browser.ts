import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Page } from "playwright";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const output = process.env.PB_SCREENSHOT_DIR ?? "/private/tmp/pb-time-zones";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const desktop = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  timezoneId: "Asia/Tokyo",
  reducedMotion: "reduce",
  serviceWorkers: "block",
});
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  timezoneId: "America/Los_Angeles",
  reducedMotion: "reduce",
  serviceWorkers: "block",
  isMobile: true,
  deviceScaleFactor: 1,
});
const page = await desktop.newPage(),
  phone = await mobile.newPage();
const errors: string[] = [];
for (const tab of [page, phone]) {
  tab.setDefaultTimeout(30_000);
  tab.on("pageerror", (error) => {
    // WebKit reports deferred observer delivery during the deliberate viewport
    // resizes as a native page error. Keep it visible, separate from app errors.
    if (
      process.argv.includes("--webkit") &&
      error.message ===
        "ResizeObserver loop completed with undelivered notifications."
    ) {
      console.warn(error.message);
      return;
    }
    errors.push(error.message);
    console.error(error.stack ?? error.message);
  });
}
async function choose(tab: Page, query: string, label: string) {
  const input = tab.getByRole("combobox", { name: "Time zone", exact: true });
  await input.fill(query);
  await tab.getByRole("option", { name: label, exact: true }).click();
}
async function shot(tab: Page, name: string) {
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(200);
  const overflow = await tab.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  );
  assert.equal(overflow, false, "Page overflows viewport");
  await tab.screenshot({ path: `${output}/${name}.png`, fullPage: false });
}
async function settings(tab: Page) {
  await tab.getByRole("button", { name: /notifications/i }).click();
  await tab.getByRole("link", { name: "Notification settings" }).click();
  await tab.getByRole("heading", { name: "Settings", exact: true }).waitFor();
}
let circleId: string | undefined;
try {
  await page.goto("http://localhost:3318/login");
  await phone.goto("http://localhost:3318/login?user=eddie");
  // Use in-app navigation so WebKit does not abort background fetches.
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  await page.getByRole("button", { name: /^Circle menu:/ }).click();
  await page
    .getByRole("menuitem", { name: "Manage circles", exact: true })
    .click();
  await page.getByRole("button", { name: "New circle", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Create a circle" });
  assert.equal(await create.getByRole("combobox").inputValue(), "Asia / Tokyo");
  await create
    .getByLabel("Circle name", { exact: true })
    .fill("Across the map");
  await choose(page, "New York", "America / New York");
  await shot(page, "create-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "create-mobile");
  await page.setViewportSize({ width: 1440, height: 1000 });
  const response = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url() === `${app}/api/circles`,
  );
  await create
    .getByRole("button", { name: "Create circle", exact: true })
    .click();
  const result = await response;
  assert.equal(result.status(), 201);
  circleId = (await result.json()).id;
  assert.ok(circleId);
  await page.waitForURL(`${app}/admin?welcome=1`);
  await page
    .getByRole("heading", { name: "Across the map is ready" })
    .waitFor();
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  const row = (
    await db.query('SELECT "timeZone" FROM "Circle" WHERE id=$1', [circleId])
  ).rows[0];
  assert.equal(row.timeZone, "America/New_York");
  await db.query(
    'INSERT INTO "Membership" ("userId","circleId",role,"createdAt") VALUES ($1,$2,\'MEMBER\',now())',
    ["demo-eddie", circleId],
  );
  await phone
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  const activeStatus = await phone.evaluate(async (id) => {
    const response = await fetch("/api/circles/active", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ circleId: id }),
    });
    return response.status;
  }, circleId);
  assert.equal(activeStatus, 200);
  await settings(page);
  await settings(phone);
  await page
    .getByRole("heading", { name: "Circle settings", exact: true })
    .waitFor();
  await phone.getByText("America / New York", { exact: true }).waitFor();
  assert.equal(
    await phone
      .getByRole("button", { name: "Edit settings", exact: true })
      .count(),
    0,
  );
  const forbidden = await mobile.request.patch(
    `${app}/api/circles/${circleId}`,
    {
      headers: { origin: app },
      data: {
        action: "settings",
        name: "Across the map",
        timeZone: "Europe/London",
      },
    },
  );
  assert.equal(forbidden.status(), 403);
  await shot(page, "settings-desktop");
  await shot(phone, "settings-member-mobile");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "settings-mobile");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await choose(page, "Kathmandu", "Asia / Kathmandu");
  await page
    .getByRole("dialog", { name: "Circle settings", exact: true })
    .getByText(/Recorded dates, task deadlines/)
    .waitFor();
  await shot(page, "edit-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "edit-mobile");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Circle settings", exact: true })
    .waitFor({ state: "hidden" });
  // The peer is in another browser zone, and must receive the shared setting live.
  await phone.getByText(/Asia \/ Kat(h)?mandu/, { exact: true }).waitFor();
  await page.getByText(/Asia \/ Kat(h)?mandu/, { exact: true }).waitFor();
  const invalid = await desktop.request.patch(
    `${app}/api/circles/${circleId}`,
    {
      headers: { origin: app },
      data: {
        action: "settings",
        name: "Across the map",
        timeZone: "Mars/Olympus",
      },
    },
  );
  assert.equal(invalid.status(), 400);
  await page.locator('a[href="/"]:visible').first().click();
  await page.waitForURL(`${app}/`);
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  assert.equal(await page.getByText(/Phoenix|MST/).count(), 0);
  assert.deepEqual(errors, []);
  console.log(`Circle timezone browser checks passed. Screenshots: ${output}`);
} catch (error) {
  await page.screenshot({ path: `${output}/failure-desktop.png` });
  await phone.screenshot({ path: `${output}/failure-mobile.png` });
  console.error(await page.locator("main").innerText());
  console.error(await phone.locator("main").innerText());
  throw error;
} finally {
  if (circleId) await db.query('DELETE FROM "Circle" WHERE id=$1', [circleId]);
  await db.end();
  await browser.close();
}
