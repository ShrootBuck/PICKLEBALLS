import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import { dateKey, shiftDateKey } from "../lib/time";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const output = "/private/tmp/pb-sleep";
await mkdir(output, { recursive: true });
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const browser = await launchFixtureBrowser();
const context = await browser.newContext({
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const circle = "demo-circle";
const today = dateKey(
  (await db.query('SELECT "timeZone" FROM "Circle" WHERE id=$1', [circle]))
    .rows[0].timeZone,
);
const insert = async (user: string, offset: number, minutes: number) =>
  db.query(
    'INSERT INTO "SleepEntry" ("userId","circleId","wakeDate",minutes) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [user, circle, shiftDateKey(today, offset), minutes],
  );
try {
  await context.request.get("http://localhost:3318/login", { maxRedirects: 0 });
  await page.goto(`${origin}/sleep`);
  await page.getByRole("heading", { name: "Sleep", exact: true }).waitFor();
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  await page.screenshot({ path: `${output}/empty.png` });
  for (const [i, m] of [438, 387, 512, 465, 0, 423, 478].entries())
    if (m) await insert("demo-you", i - 6, m);
  await insert("demo-eddie", 0, 491);
  await insert("demo-jules", 0, 406);
  await page.getByText("8h 11m", { exact: true }).waitFor();
  const sheet = page.getByRole("dialog", { name: "Log sleep" });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 920 : 844 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.mouse.click(2, 2);
    await page.waitForTimeout(350);
    const chart = page.getByRole("navigation", { name: "Your sleep history" });
    assert(
      await chart.evaluate((node) => {
        const bars = Array.from(node.children);
        return (
          bars.length === 7 &&
          bars[0].getBoundingClientRect().y ===
            bars[6].getBoundingClientRect().y &&
          getComputedStyle(bars[0]).color !== getComputedStyle(bars[6]).color
        );
      }),
      "Selected night should stand out in a single row.",
    );
    const path = width === 1440 ? "desktop" : `mobile-${width}`;
    await page.screenshot({ path: `${output}/${path}.png` });
    assert(
      await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(".section-tabs, main"),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
    );
    await page.getByRole("button", { name: "Update sleep" }).click();
    await sheet.waitFor();
    const input = sheet.locator("input[type=file]");
    const consent = sheet.getByRole("checkbox");
    const share = sheet.getByRole("button", {
      name: "Read and share duration",
    });
    assert.equal(await consent.count(), 0);
    assert(await share.isDisabled());
    const file = {
      name: "Sleep.png",
      mimeType: "image/png",
      buffer: Buffer.from("invalid image"),
    };
    await input.setInputFiles(file);
    assert(!(await consent.isChecked()));
    assert(await share.isDisabled());
    await consent.click();
    assert(await share.isEnabled());
    await input.setInputFiles({ ...file, name: "Last night.png" });
    assert(!(await consent.isChecked()));
    await page.waitForTimeout(320);
    await page.screenshot({ path: `${output}/picker-${path}.png` });
    if (width === 390) {
      await consent.click();
      await share.click();
      await sheet
        .getByRole("alert")
        .getByText(/Could not read/)
        .waitFor();
    }
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
  }
  await page.getByRole("link", { name: "Previous day" }).click();
  await page.getByText("7h 3m", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Next day" }).click();
  await page.getByText("7h 58m", { exact: true }).waitFor();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove sleep entry" }).click();
  await page.getByRole("button", { name: "Log sleep", exact: true }).waitFor();
  await page
    .getByRole("button", { name: /Create a task/ })
    .last()
    .click();
  await page.getByRole("button", { name: /Log sleep Share/ }).click();
  await sheet.waitFor();
  // Simulate only a successful read here. Integration tests cover the SDK
  // request, sanitization and database write with provider responses stubbed.
  await page.route("**/api/sleep?*", async (route) => {
    const request = route.request();
    assert.equal(request.method(), "POST");
    assert.equal(request.headers()["x-sleep-consent"], "yes");
    assert.equal(request.headers()["content-type"], "image/png");
    assert.equal(new URL(request.url()).searchParams.get("day"), today);
    await insert("demo-you", 0, 473);
    await route.fulfill({ json: { minutes: 473 } });
  });
  await sheet.locator("input[type=file]").setInputFiles({
    name: "Sleep.png",
    mimeType: "image/png",
    buffer: Buffer.from("fixture"),
  });
  await sheet.getByRole("checkbox").click();
  await sheet.getByRole("button", { name: "Read and share duration" }).click();
  await sheet.waitFor({ state: "detached" });
  await page.getByText("7h 53m", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Sleep board, realtime, navigation, upload guard, replacement consent, invalid image, removal, and plus menu passed.",
  );
} finally {
  await browser.close();
  await db.query('DELETE FROM "SleepEntry" WHERE "circleId"=$1', [circle]);
  await db.end();
}
