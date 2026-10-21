import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import sharp from "sharp";
import { launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const output = "/private/tmp/pb-tracking-removal";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
const page = await context.newPage();
page.setDefaultTimeout(30000);
const errors: string[] = [];
let phase = "initial load";
page.on("pageerror", (error) => {
  errors.push(error.message);
  console.error(`Browser error during ${phase}: ${error.message}`);
});
const removed = /Timeblock|Start timer|Switch timer|Recorded time|Stopwatch/i;
async function fits() {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
}
try {
  await page.goto("http://localhost:3318/login");
  await page.locator("#main h1").waitFor();
  await page.getByRole("button", { name: "Add task", exact: true }).waitFor();
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  assert.equal(await nav.locator(".app-nav-group").count(), 1);
  assert.equal(await nav.locator(".app-nav-heading").count(), 0);
  assert.equal(await page.getByRole("link", { name: /timeblock/i }).count(), 0);
  assert(!removed.test(await page.locator("#main").innerText()));
  await page.screenshot({ path: `${output}/desktop.png` });
  for (const path of [
    "/timeblock",
    "/api/timeblocks/pdf",
    "/api/timeblocks/routine",
    "/api/timeblocks/chat",
    "/api/timeblocks/chat/files",
    "/api/timeblocks/chat/files/removed",
    "/api/work-sessions",
    "/api/work-sessions/removed",
  ]) {
    assert.equal(
      (await context.request.get(`${origin}${path}`)).status(),
      404,
      path,
    );
    if (path.startsWith("/api/"))
      assert.equal(
        (await context.request.post(`${origin}${path}`, { data: {} })).status(),
        404,
        path,
      );
  }
  phase = "task creation";
  const title = "Finish the physics problem set";
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  await page.getByLabel("What will you do?", { exact: true }).fill(title);
  assert(!removed.test(await sheet.innerText()));
  await page.screenshot({ path: `${output}/desktop-create-task.png` });
  const created = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/commitments") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Save task", exact: true }).click();
  const createdResponse = await created;
  assert.equal(createdResponse.status(), 201);
  const { task } = await createdResponse.json();
  await sheet.waitFor({ state: "hidden" });
  phase = "proof attachment";
  const article = page.locator(`#task-${task.id}`);
  await article.getByRole("button", { name: /Post proof/ }).click();
  const png = await sharp({
    create: { width: 400, height: 300, channels: 3, background: "#547e66" },
  })
    .png()
    .toBuffer();
  await sheet
    .locator('input[type="file"][multiple]')
    .setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: png });
  phase = "proof details";
  await sheet.getByRole("button", { name: "Next", exact: true }).click();
  await page
    .getByLabel("Add a caption", { exact: false })
    .fill("Proof with no work interval.");
  assert.equal(await sheet.locator('input[type="datetime-local"]').count(), 0);
  assert(!/Time spent|Recorded work|Stopwatch/i.test(await sheet.innerText()));
  await page.screenshot({ path: `${output}/desktop-proof.png` });
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await sheet.waitFor({ state: "hidden" });
  phase = "mobile proof";
  await page.setViewportSize({ width: 390, height: 844 });
  await article.getByRole("button", { name: /Post proof/ }).click();
  await page.getByLabel("Add a caption", { exact: false }).waitFor();
  assert.equal(
    await page.getByLabel("Add a caption", { exact: false }).inputValue(),
    "Proof with no work interval.",
  );
  await fits();
  await page.screenshot({ path: `${output}/mobile-proof.png` });
  phase = "submit proof";
  const posted = page.waitForResponse(
    (r) =>
      r.url().endsWith(`/api/commitments/${task.id}/proof`) &&
      r.request().method() === "POST",
  );
  await sheet.getByRole("button", { name: "Post proof", exact: true }).click();
  const response = await posted;
  assert.equal(response.status(), 201, await response.text());
  const payload = response.request().postDataJSON();
  assert.deepEqual(Object.keys(payload).sort(), ["mediaIds", "note"]);
  await sheet.waitFor({ state: "hidden" });
  phase = "mobile navigation";
  await page.getByRole("button", { name: "Browse all pages" }).click();
  const drawer = page.locator(".app-navigation-sheet");
  await drawer.waitFor();
  const allPages = drawer.getByRole("navigation", { name: "All pages" });
  assert.equal(await allPages.getByText(/Your day|Your circle/).count(), 0);
  assert.equal(
    await allPages.getByRole("link", { name: /timeblock/i }).count(),
    0,
  );
  await fits();
  await page.screenshot({ path: `${output}/mobile-navigation.png` });
  phase = "streaks";
  await allPages.getByRole("link", { name: "Streaks", exact: true }).click();
  await page.waitForURL(`${origin}/streaks`);
  await page.locator("#main h1").waitFor();
  await page.setViewportSize({ width: 320, height: 740 });
  await fits();
  assert.deepEqual(errors, []);
  console.log(
    "Removed routes return 404; unified navigation, task creation, and untimed proof upload pass on desktop/mobile. No runtime errors.",
  );
} finally {
  await browser.close();
}
