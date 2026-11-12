// Run against bun run test:fixture. Writes stay in its disposable database.
// Set PB_SCREENSHOT_DIR to also save desktop and mobile renders. Use a folder
// outside the repository: new files there make the dev server reload tabs.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Page } from "playwright";
import { dateKey } from "@/lib/time";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const output = process.env.PB_SCREENSHOT_DIR;
if (output) await mkdir(output, { recursive: true });
const names = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const browser = await launchFixtureBrowser();
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const repeats = async () =>
  (
    await db.query(
      `SELECT id, title, weekdays, "pausedAt" FROM "RecurringTask" WHERE "userId" = 'demo-you'`,
    )
  ).rows as {
    id: string;
    title: string;
    weekdays: number[];
    pausedAt: Date | null;
  }[];
const made = async (title: string) =>
  (
    await db.query(
      `SELECT "recurringTaskId", "createdAt", "dueAt" FROM "Commitment" WHERE "userId" = 'demo-you' AND title = $1`,
      [title],
    )
  ).rows as { recurringTaskId: string | null; createdAt: Date; dueAt: Date }[];

async function shot(page: Page, name: string) {
  if (!output) return;
  // Let hover and press transitions settle so the render shows resting states.
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${output}/${name}.png` });
}

// Controls render on the server first. Clicking before the page hydrates
// does nothing, so wait for its scripts to settle.
async function openToday(page: Page) {
  await page.goto(app);
  await page.getByRole("button", { name: "Add task", exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
}

async function fillRepeat(page: Page, title: string, days: number[]) {
  const dialog = page.getByRole("dialog", { name: "Make a commitment" });
  await dialog.getByLabel("What will you do?").fill(title);
  const picker = dialog.getByRole("group", { name: /^Repeat/ });
  for (const day of days)
    await picker.getByRole("button", { name: names[day], exact: true }).click();
  return dialog;
}

try {
  await db.query(
    `DELETE FROM "Commitment" WHERE "userId" = 'demo-you' AND title IN ('Workout', 'Morning workout')`,
  );
  await db.query(`DELETE FROM "RecurringTask" WHERE "userId" = 'demo-you'`);
  const {
    rows: [{ timeZone }],
  } = await db.query(
    `SELECT "timeZone" FROM "Circle" WHERE id = 'demo-circle'`,
  );
  const today = new Date(`${dateKey(timeZone)}T00:00:00Z`).getUTCDay();
  // Always include today so the first task can start right away.
  const days = [...new Set([1, 3, 5, today])].sort((a, b) => a - b);

  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  for (const context of [desktop, mobile]) {
    await context.request.get("http://localhost:3318/login");
    context.setDefaultTimeout(20_000);
  }
  const page = await desktop.newPage();
  const phone = await mobile.newPage();
  const errors: string[] = [];
  for (const tab of [page, phone])
    tab.on("pageerror", (error) => errors.push(error.message));

  console.log("Composing a repeating task");
  // The phone goes first. A dev server compiling on its first request can
  // reload other tabs, which would close a composer left open there.
  await openToday(phone);
  await phone
    .getByRole("region", { name: "Your tasks" })
    .getByRole("button", { name: "Add task" })
    .click();
  await fillRepeat(phone, "Workout", days);
  await phone.getByRole("checkbox", { name: "Start today" }).waitFor();
  await shot(phone, "mobile-composer");
  await phone.keyboard.press("Escape");

  await openToday(page);
  const card = page.getByRole("region", { name: "Your tasks" });
  await card.getByRole("button", { name: "Add task" }).click();
  const dialog = await fillRepeat(page, "Workout", days);
  await dialog.getByText(/A new task appears on each of those days/).waitFor();
  const startToday = dialog.getByRole("checkbox", { name: "Start today" });
  assert.equal(await startToday.isChecked(), true);
  await shot(page, "desktop-composer");

  console.log("Saving");
  await dialog.getByRole("button", { name: "Save task", exact: true }).click();
  await page.getByText("Repeating task saved.").waitFor();
  const task = card.locator("article").filter({ hasText: "Workout" });
  await task.getByText(/^Repeats /).waitFor();
  const [repeat] = await repeats();
  assert.deepEqual(repeat.weekdays, days);
  const [first] = await made("Workout");
  assert.equal(first.recurringTaskId, repeat.id);
  // Proof is due 24 hours after the circle's day began.
  assert.equal(first.dueAt.getTime() - first.createdAt.getTime(), 86_400_000);

  console.log("Managing the repeat");
  await card.getByRole("button", { name: /^Repeating · 1/ }).click();
  const row = card.getByRole("listitem").filter({ hasText: "Workout" });
  await row.getByText(/On today’s list/).waitFor();
  await page.getByRole("heading", { name: /^Good / }).scrollIntoViewIfNeeded();
  await shot(page, "desktop-today");
  await row.scrollIntoViewIfNeeded();
  await shot(page, "desktop-repeating");
  await openToday(phone);
  const phoneCard = phone.getByRole("region", { name: "Your tasks" });
  await phoneCard.getByRole("button", { name: /^Repeating · 1/ }).click();
  await phoneCard
    .locator("article")
    .filter({ hasText: "Workout" })
    .scrollIntoViewIfNeeded();
  await shot(phone, "mobile-today");
  await phoneCard.getByRole("listitem").scrollIntoViewIfNeeded();
  await shot(phone, "mobile-repeating");

  const options = row.getByRole("button", {
    name: "Options for repeating task Workout",
  });
  await options.click();
  await page.getByRole("menuitem", { name: "Pause" }).click();
  await row.getByText("Paused", { exact: true }).first().waitFor();
  assert.ok((await repeats())[0].pausedAt);
  await options.click();
  await page.getByRole("menuitem", { name: "Resume" }).click();
  await row.getByText(/On today’s list/).waitFor();
  assert.equal((await repeats())[0].pausedAt, null);
  // Resuming the same day never adds a second task.
  assert.equal((await made("Workout")).length, 1);

  console.log("Editing the repeat");
  await options.click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit repeating task" });
  await edit.getByLabel("What will you do?").fill("Morning workout");
  await edit.getByRole("button", { name: "Save task", exact: true }).click();
  await card
    .getByRole("listitem")
    .filter({ hasText: "Morning workout" })
    .waitFor();
  // Today's promise keeps the name it was made with.
  assert.equal((await made("Workout")).length, 1);
  assert.equal((await made("Morning workout")).length, 0);

  console.log("Stopping the repeat");
  await card
    .getByRole("button", {
      name: "Options for repeating task Morning workout",
    })
    .click();
  await page.getByRole("menuitem", { name: "Stop repeating" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Stop repeating this task?",
  });
  await confirm.getByRole("button", { name: "Stop repeating" }).click();
  // The page behind an open dialog is hidden from role queries.
  await confirm.waitFor({ state: "hidden" });
  await card.getByRole("button", { name: /^Repeating/ }).waitFor({
    state: "detached",
  });
  assert.equal((await repeats()).length, 0);
  assert.equal((await made("Workout"))[0].recurringTaskId, null);
  await task.waitFor();
  assert.deepEqual(errors, []);
  console.log("Repeating tasks browser checks passed.");
} finally {
  await db.end();
  await browser.close();
}
