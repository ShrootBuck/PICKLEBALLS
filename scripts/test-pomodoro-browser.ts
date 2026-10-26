import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import type { Page } from "playwright";
import { type PomodoroState, pomodoroStorageKey } from "@/lib/pomodoro";
import { launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const output = "/private/tmp/pb-pomodoro";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
let inspectedPage: Page | null = null;
async function reload(page: Page) {
  // Let unrelated shell requests finish before intentionally unloading the
  // page. WebKit reports aborted dev-server fetches as page errors otherwise.
  await page.waitForLoadState("networkidle");
  await page.reload();
}
try {
  const context = await browser.newContext({
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 1100 },
    serviceWorkers: "block",
  });
  context.setDefaultTimeout(20_000);
  await context.request.get("http://localhost:3318/login");
  const page = await context.newPage();
  inspectedPage = page;
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    console.error(page.url(), error.stack);
    errors.push(error.message);
  });
  await page.goto(`${app}/pomodoro`);
  const start = page.getByRole("button", { name: "Start focus", exact: true });
  await start.waitFor();
  await page.waitForFunction(
    () => !document.querySelector('[aria-busy="true"]'),
  );
  assert.equal(await page.getByRole("timer").innerText(), "25:00");
  // Simulate another tab briefly holding the persistence lock. Typing must
  // stay immediate even while earlier saves have not committed yet.
  await page.evaluate((key) => {
    if (navigator.locks)
      void navigator.locks.request(
        key,
        () => new Promise<void>((resolve) => setTimeout(resolve, 700)),
      );
  }, pomodoroStorageKey("demo-you"));
  await page
    .getByLabel("What are you focusing on?")
    .pressSequentially("Physics problem set", { delay: 30 });
  assert.equal(
    await page.getByLabel("What are you focusing on?").inputValue(),
    "Physics problem set",
  );
  console.log("Checking timer settings and defaults");
  await page
    .getByRole("button", { name: "Timer settings", exact: true })
    .click();
  await page.getByLabel("Focus (minutes)", { exact: true }).fill("1");
  await page.getByLabel("Short break (minutes)", { exact: true }).fill("1");
  await page.getByLabel("Long break (minutes)", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("timer").filter({ hasText: "01:00" }).waitFor();
  await start.click();
  await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
  const key = pomodoroStorageKey("demo-you");
  const read = async () =>
    JSON.parse(
      (await page.evaluate((key) => localStorage.getItem(key), key)) ?? "null",
    ) as PomodoroState;
  const first = await read();
  assert.equal(first.status, "running");
  console.log("Checking navigation, reload, and shared tabs");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Today", exact: true })
    .click();
  await page.getByRole("region", { name: "Pomodoro timer" }).waitFor();
  await page.getByRole("button", { name: "Pause Pomodoro" }).click();
  await page.getByText("Paused", { exact: true }).waitFor();
  const paused = await read();
  assert.equal(paused.status, "paused");
  await page.screenshot({
    path: `${output}/${engine}-desktop-bar.png`,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: `${output}/${engine}-mobile-bar.png`,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await reload(page);
  await page.getByText("Paused", { exact: true }).waitFor();
  assert.equal((await read()).remainingMs, paused.remainingMs);
  await page.getByRole("link", { name: "Open Pomodoro timer" }).click();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  const second = await context.newPage();
  second.on("pageerror", (error) => {
    console.error(second.url(), error.stack);
    errors.push(error.message);
  });
  await second.goto(`${app}/pomodoro`);
  await second.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Resume", exact: true }).waitFor();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.getByRole("button", { name: "Keep going", exact: true }).click();
  assert.equal((await read()).status, "paused");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await start.waitFor();
  assert.equal((await read()).sessions.length, 0);
  await start.click();
  await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
  // Advance only the stored deadline, exercising real timers and both tabs'
  // storage listeners without waiting a minute or mocking the timer code.
  await second.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key) ?? "{}");
    state.endsAt = Date.now() + 1200;
    localStorage.setItem(key, JSON.stringify(state));
  }, key);
  await reload(second);
  await page.getByText("Focus complete.", { exact: true }).waitFor();
  await second.getByText("Focus complete.", { exact: true }).waitFor();
  assert.equal((await read()).sessions.length, 1);
  assert.equal((await read()).mode, "short");
  assert.equal((await read()).sessions[0].label, "Physics problem set");
  await reload(page);
  await page.getByText("Focus complete.", { exact: true }).waitFor();
  assert.equal((await read()).sessions.length, 1);
  await second.waitForLoadState("networkidle");
  await second.close();
  console.log("Checking skip, automatic breaks, and settings persistence");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await start.waitFor();
  await page
    .getByRole("button", { name: "Timer settings", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Automatically start breaks", exact: true })
    .check();
  await page
    .getByLabel("Rounds before a long break", { exact: true })
    .fill("2");
  await page.getByRole("button", { name: "Save settings" }).click();
  await start.click();
  await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key) ?? "{}");
    state.endsAt = Date.now() - 3 * 60_000;
    localStorage.setItem(key, JSON.stringify(state));
  }, key);
  await reload(page);
  await start.waitFor();
  await page.getByText("Long break complete.", { exact: true }).waitFor();
  assert.equal((await read()).sessions.length, 2);
  assert.equal((await read()).completedInCycle, 0);
  assert.equal((await read()).status, "idle");
  await page
    .getByRole("button", { name: "Timer settings", exact: true })
    .click();
  await page.getByRole("button", { name: "Restore defaults" }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("timer").filter({ hasText: "25:00" }).waitFor();
  await reload(page);
  await start.waitFor();
  assert.equal((await read()).settings.focus, 25);
  assert.equal((await read()).settings.rounds, 4);
  await page.getByRole("button", { name: "Short break", exact: true }).click();
  await page.getByRole("timer").filter({ hasText: "05:00" }).waitFor();
  await page.getByRole("button", { name: "Long break", exact: true }).click();
  await page.getByRole("timer").filter({ hasText: "15:00" }).waitFor();
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("timer").filter({ hasText: "25:00" }).waitFor();
  await page.screenshot({
    path: `${output}/${engine}-desktop.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: `${output}/${engine}-mobile.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page
    .getByRole("button", { name: "Timer settings", exact: true })
    .click();
  await page.getByRole("dialog").waitFor();
  await page.screenshot({
    path: `${output}/${engine}-mobile-settings.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Save settings" }).click();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `No overflow at ${width}px`,
    );
    assert.ok(
      await page
        .locator(".pomodoro-main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      `Timer fits at ${width}px`,
    );
  }
  console.log("Checking account isolation and unavailable storage");
  await page.waitForLoadState("networkidle");
  await context.request.get("http://localhost:3318/login?user=eddie");
  await reload(page);
  await start.waitFor();
  await page.waitForFunction(
    () => !document.querySelector('[aria-busy="true"]'),
  );
  assert.equal(
    await page.getByLabel("What are you focusing on?").inputValue(),
    "",
  );
  await page.getByText("A fresh start", { exact: true }).waitFor();
  const unavailable = await browser.newContext();
  await unavailable.request.get("http://localhost:3318/login");
  await unavailable.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage disabled", "QuotaExceededError");
    };
  });
  const fallback = await unavailable.newPage();
  await fallback.goto(`${app}/pomodoro`);
  await fallback
    .getByRole("button", { name: "Start focus", exact: true })
    .click();
  await fallback.getByText("Browser storage is unavailable").waitFor();
  await fallback.getByRole("button", { name: "Pause", exact: true }).click();
  await fallback.getByRole("button", { name: "Resume", exact: true }).waitFor();
  await unavailable.close();
  assert.deepEqual(errors, []);
  console.log(
    `Passed ${engine}: defaults, settings, typed labels, pause/resume, navigation, reload, cross-tab completion once, skip/reset, account isolation, storage fallback, and responsive layouts. Screenshots: ${output}`,
  );
} catch (error) {
  if (inspectedPage && !inspectedPage.isClosed()) {
    await inspectedPage.screenshot({
      path: `${output}/${engine}-failure.png`,
      animations: "disabled",
    });
    console.error(
      "Failure state",
      await inspectedPage.evaluate(
        (key) => ({
          url: location.href,
          timer: localStorage.getItem(key),
          text: document.body.innerText.slice(0, 2000),
        }),
        pomodoroStorageKey("demo-you"),
      ),
    );
  }
  throw error;
} finally {
  await browser.close();
}
