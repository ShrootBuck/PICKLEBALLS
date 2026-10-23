import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Request as BrowserRequest, Page } from "playwright";
import { localDateTimeValue } from "../lib/time";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const output = `/private/tmp/pb-banners/${engine}`;
await mkdir(output, { recursive: true });
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const previous = (
  await db.query('SELECT "discordId" FROM "User" WHERE id = $1', ["demo-you"])
).rows[0].discordId;
await db.query('UPDATE "User" SET "discordId" = $1 WHERE id = $2', [
  "1104218586039455774",
  "demo-you",
]);
const browser = await launchFixtureBrowser();
const adminContext = await browser.newContext({
  viewport: { width: 1440, height: 1100 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
  timezoneId: "Europe/London",
});
const userContext = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
  timezoneId: "America/New_York",
});
const guestContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
await guestContext.addInitScript(() => {
  const read = Storage.prototype.getItem;
  const write = Storage.prototype.setItem;
  Storage.prototype.getItem = function (key) {
    if (key.startsWith("pb:banner:"))
      throw new DOMException("Storage blocked", "SecurityError");
    return read.call(this, key);
  };
  Storage.prototype.setItem = function (key, value) {
    if (key.startsWith("pb:banner:"))
      throw new DOMException("Storage blocked", "SecurityError");
    return write.call(this, key, value);
  };
});
const admin = await adminContext.newPage();
const user = await userContext.newPage();
const guest = await guestContext.newPage();
const errors: string[] = [];
const inFlight = new Map<Page, Set<BrowserRequest>>();
for (const page of [admin, user, guest]) {
  const requests = new Set<BrowserRequest>();
  inFlight.set(page, requests);
  page.on("request", (request) => {
    if (request.url().startsWith(`${origin}/api/`)) requests.add(request);
  });
  page.on("requestfinished", (request) => {
    requests.delete(request);
  });
  page.on("requestfailed", (request) => {
    requests.delete(request);
  });
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (error) => errors.push(error.message));
}
async function settle(page: Page) {
  // WebKit reports native access-control errors when a navigation aborts an
  // in-flight same-origin fetch. Finish those reads before testing a reload.
  let quiet = 0;
  for (let attempt = 0; attempt < 150; attempt++) {
    await page.waitForTimeout(200);
    quiet = inFlight.get(page)?.size ? 0 : quiet + 1;
    if (quiet === 2) return;
  }
  throw new Error("API reads did not settle before reloading.");
}
const prefix = `Banner ${engine} ${Date.now()}`;
const ids = new Set<string>();
const local = (time: number) =>
  localDateTimeValue(new Date(time), "Europe/London", true);
const strip = (page: Page, id: string) =>
  page.locator(`[data-banner-id="${id}"]`);
async function mutate(method: string, body?: unknown, id?: string) {
  const response = await adminContext.request.fetch(
    `${origin}/api/superadmin/banners${id ? `/${id}` : ""}`,
    {
      method,
      headers: { origin },
      ...(body
        ? {
            data: {
              ...(body as Record<string, unknown>),
              timeZone: "Europe/London",
            },
          }
        : {}),
    },
  );
  assert(response.ok(), `${response.status()} ${await response.text()}`);
  const snapshot = await response.json();
  for (const banner of snapshot.banners)
    if (banner.message.startsWith(prefix)) ids.add(banner.id);
  return snapshot;
}
async function fit(page: Page) {
  const sizes = await page.evaluate(() => ({
    width: innerWidth,
    document: document.documentElement.scrollWidth,
    main: document.querySelector("#main")?.clientWidth,
    content: document.querySelector("#main")?.scrollWidth,
  }));
  assert(
    sizes.document <= sizes.width + 1,
    `Document overflow ${JSON.stringify(sizes)}`,
  );
  if (sizes.main && sizes.content)
    assert(
      sizes.content <= sizes.main + 1,
      `Main overflow ${JSON.stringify(sizes)}`,
    );
}
async function chooseSchedule(label: string, value: string) {
  const [day, time] = value.split("T");
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  await admin.getByLabel(label, { exact: true }).click();
  await admin
    .locator(`[data-slot=calendar] button[data-day="${month}/${date}/${year}"]`)
    .click();
  for (const [part, option] of [
    ["hour", String(hour % 12 || 12)],
    ["minute", String(minute).padStart(2, "0")],
    ["AM/PM", hour >= 12 ? "PM" : "AM"],
  ]) {
    await admin
      .getByRole("combobox", { name: `${label} ${part}`, exact: true })
      .click();
    await admin.getByRole("option", { name: option, exact: true }).click();
  }
}
try {
  await adminContext.request.get("http://localhost:3318/login", {
    maxRedirects: 0,
  });
  await userContext.request.get("http://localhost:3318/login?user=eddie", {
    maxRedirects: 0,
  });
  await admin.goto(`${origin}/superadmin/banners`);
  await admin.getByRole("heading", { name: "Banners", exact: true }).waitFor();
  // Wait for hydration before typing into the server-rendered form.
  await admin
    .locator("[data-realtime-connection=live]")
    .waitFor({ state: "attached" });
  const firstMessage = `${prefix}: A custom message, with no automatic maintenance wording.`;
  const start = localDateTimeValue(
    new Date(Date.now() - 300_000),
    "Europe/London",
  );
  const end = localDateTimeValue(
    new Date(Date.now() + 3600_000),
    "Europe/London",
  );
  await admin.getByLabel("Message", { exact: true }).fill(firstMessage);
  assert.equal(
    await admin
      .locator(
        'input[type="color"], input[type="datetime-local"], input[type="time"]',
      )
      .count(),
    0,
  );
  await admin.getByRole("button", { name: "Blue", exact: true }).click();
  assert.equal(
    await admin.getByLabel("Color hex code").inputValue(),
    "#60a5fa",
  );
  await admin.getByLabel("Color hex code").fill("#2e1065");
  assert.equal(
    await admin
      .getByRole("button", { name: "Blue", exact: true })
      .getAttribute("aria-pressed"),
    "false",
  );
  await chooseSchedule("Start banner", `${start.slice(0, 10)}T00:00`);
  await chooseSchedule("End banner", `${end.slice(0, 10)}T12:00`);
  assert.equal(
    await admin
      .getByRole("combobox", { name: "Start banner AM/PM", exact: true })
      .innerText(),
    "AM",
  );
  assert.equal(
    await admin
      .getByRole("combobox", { name: "End banner AM/PM", exact: true })
      .innerText(),
    "PM",
  );
  await chooseSchedule("Start banner", start);
  await chooseSchedule("End banner", end);
  for (const width of [320, 390]) {
    await admin.setViewportSize({ width, height: 844 });
    await admin.getByLabel("Start banner", { exact: true }).click();
    await fit(admin);
    const popup = admin.locator("[data-slot=popover-content]");
    await popup.waitFor();
    const calendarSize = await popup.evaluate((element) => ({
      content: element.scrollWidth,
      width: element.clientWidth,
    }));
    assert(
      calendarSize.content <= calendarSize.width + 1,
      `Calendar must fit without horizontal scrolling: ${JSON.stringify(calendarSize)}`,
    );
    await admin.screenshot({
      path: `${output}/schedule-${width}.png`,
      fullPage: true,
    });
    await admin.keyboard.press("Escape");
  }
  await admin.setViewportSize({ width: 1440, height: 1100 });
  await admin.getByLabel("Start banner", { exact: true }).click();
  await admin.screenshot({
    path: `${output}/schedule-desktop.png`,
    fullPage: true,
  });
  await admin.keyboard.press("Escape");
  await admin
    .getByRole("checkbox", { name: "Dismissible", exact: true })
    .check();
  await admin
    .getByRole("button", { name: "Create banner", exact: true })
    .click();
  const firstCard = admin
    .locator("[data-admin-banner-id]")
    .filter({ hasText: firstMessage });
  await firstCard.waitFor();
  const first = await firstCard.getAttribute("data-admin-banner-id");
  assert(first);
  ids.add(first);
  const saved = (
    await db.query(
      'SELECT *, "startsAt" AT TIME ZONE \'UTC\' AS "startsAt", "endsAt" AT TIME ZONE \'UTC\' AS "endsAt" FROM "Banner" WHERE id = $1',
      [first],
    )
  ).rows[0];
  assert.equal(localDateTimeValue(saved.startsAt, "Europe/London"), start);
  assert.equal(localDateTimeValue(saved.endsAt, "Europe/London"), end);
  assert.equal(saved.dismissible, true);
  assert.equal(saved.color, "#2e1065");
  // Exercise SSR with a saved schedule, including Safari's date formatting.
  await settle(admin);
  await admin.reload();
  await admin
    .locator("[data-realtime-connection=live]")
    .waitFor({ state: "attached" });
  await firstCard.waitFor();

  await user.goto(`${origin}/help?new=1`);
  await user
    .locator("[data-realtime-connection=live]")
    .waitFor({ state: "attached" });
  await strip(user, first).waitFor();
  await user
    .getByLabel("Subject", { exact: true })
    .fill("Unsaved draft survives banner updates");
  await guest.goto(`${origin}/sign-in`);
  await strip(guest, first).waitFor();
  const secondInput = {
    message: `${prefix}: This second banner stays until its end time.`,
    color: "#fbbf24",
    dismissible: false,
    startsAt: local(Date.now() - 60_000),
    endsAt: local(Date.now() + 3600_000),
  };
  const created = await mutate("POST", secondInput);
  const second = created.banners.find(
    (banner: { message: string }) => banner.message === secondInput.message,
  ).id;
  await strip(user, second).waitFor();
  assert.equal(
    await user.locator("[data-slot=global-banners] [data-banner-id]").count(),
    2,
  );
  assert.equal(
    await strip(user, second)
      .getByRole("button", { name: "Dismiss banner" })
      .count(),
    0,
  );
  assert.equal(
    await strip(user, first)
      .locator("[role=status]")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(46, 16, 101)",
  );
  await guest.evaluate(() => window.dispatchEvent(new Event("focus")));
  await strip(guest, second).waitFor();
  await strip(guest, first)
    .getByRole("button", { name: "Dismiss banner" })
    .click();
  await strip(guest, first).waitFor({ state: "detached" });
  const guestRefresh = guest.waitForResponse(
    (response) => response.url().endsWith("/api/banners") && response.ok(),
  );
  await guest.evaluate(() => window.dispatchEvent(new Event("focus")));
  await guestRefresh;
  await strip(guest, second).waitFor();
  assert.equal(
    await strip(guest, first).count(),
    0,
    "In-memory dismissal survives unavailable storage",
  );

  await strip(user, first)
    .getByRole("button", { name: "Dismiss banner" })
    .click();
  await strip(user, first).waitFor({ state: "detached" });
  await strip(user, second).waitFor();
  await settle(user);
  await user.reload();
  await user
    .locator("[data-realtime-connection=live]")
    .waitFor({ state: "attached" });
  await strip(user, second).waitFor();
  assert.equal(
    await strip(user, first).count(),
    0,
    "Dismissal survives reload",
  );
  await user
    .getByLabel("Subject", { exact: true })
    .fill("Unsaved draft survives banner updates");

  await firstCard.getByRole("button", { name: "Edit", exact: true }).click();
  await admin
    .getByLabel("Message", { exact: true })
    .fill(`${prefix}: Updated announcement`);
  await admin
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await strip(user, first)
    .getByText(`${prefix}: Updated announcement`, { exact: true })
    .waitFor();
  assert.equal(
    await user.getByLabel("Subject", { exact: true }).inputValue(),
    "Unsaved draft survives banner updates",
  );

  // The schedule transitions without a page reload or a background worker.
  const time = Date.now();
  const timed = {
    ...secondInput,
    message: `${prefix}: Short window`,
    startsAt: local(time + 4000),
    endsAt: local(time + 8000),
  };
  const timedSnapshot = await mutate("POST", timed);
  const timedId = timedSnapshot.banners.find(
    (banner: { message: string }) => banner.message === timed.message,
  ).id;
  assert.equal(await strip(user, timedId).count(), 0);
  await strip(user, timedId).waitFor({ timeout: 7000 });
  await strip(user, timedId).waitFor({ state: "detached", timeout: 7000 });
  await strip(user, first).waitFor();
  await strip(user, second).waitFor();

  for (const width of [320, 390, 768, 1440]) {
    await admin.setViewportSize({ width, height: 1100 });
    await admin.getByLabel("Message", { exact: true }).scrollIntoViewIfNeeded();
    await fit(admin);
    await admin.screenshot({
      path: `${output}/admin-${width}.png`,
      animations: "disabled",
    });
    await user.setViewportSize({ width, height: 900 });
    await fit(user);
    await user.screenshot({
      path: `${output}/stacked-${width}.png`,
      animations: "disabled",
    });
  }
  await fit(guest);
  await guest.screenshot({
    path: `${output}/sign-in.png`,
    animations: "disabled",
  });
  const secondCard = admin.locator(`[data-admin-banner-id="${second}"]`);
  await secondCard.getByRole("button", { name: "Delete", exact: true }).click();
  await strip(user, second).waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log(
    `Banner ${engine} checks passed: editor-local times, creation/edit/delete, stacking, color, exact windows, dismissals, live updates, drafts, guests, 320–1440px.`,
  );
} catch (error) {
  console.error(
    await admin
      .locator("form")
      .evaluate((form) =>
        [...form.querySelectorAll("input, textarea")].map((node) => {
          const input = node as HTMLInputElement;
          return {
            id: input.id,
            value: input.value,
            valid: input.validity.valid,
            message: input.validationMessage,
          };
        }),
      )
      .catch(() => []),
  );
  console.error(await admin.locator('[role="alert"]').allTextContents());
  await admin.screenshot({ path: `${output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await db.query('DELETE FROM "Banner" WHERE id = ANY($1) OR message LIKE $2', [
    [...ids],
    `${prefix}%`,
  ]);
  await db.query('UPDATE "User" SET "discordId" = $1 WHERE id = $2', [
    previous,
    "demo-you",
  ]);
  await browser.close();
  await db.end();
}
