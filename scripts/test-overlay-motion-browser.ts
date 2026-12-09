import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";
import { createCheckInPost } from "./post-fixtures";

Object.assign(process.env, fixtureEnvironment);
const { getPrisma } = await import("../lib/prisma");
const db = getPrisma();
const stamp = Date.now();
const checkIn = await db.checkIn.upsert({
  where: {
    userId_circleId_day: {
      userId: "demo-eddie",
      circleId: "demo-circle",
      day: new Date("2026-10-26"),
    },
  },
  create: {
    userId: "demo-eddie",
    circleId: "demo-circle",
    day: new Date("2026-10-26"),
    signal: "YAY",
  },
  update: {},
});
const post = await createCheckInPost(db, {
  checkInId: checkIn.id,
  userId: "demo-eddie",
  circleId: "demo-circle",
  day: checkIn.day,
  signal: "YAY",
  valence: 65,
  feelings: ["hopeful", "proud"],
  journal:
    "Finished my physics practice and made time for a walk. Feeling good about the progress today.",
  createdAt: new Date(stamp),
  requiredApprovals: 2,
});
const output = "/private/tmp/pb-motion";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.request.get("http://localhost:3318/login");
  await page.goto("http://localhost:3317/squad");
  const card = page
    .locator("article")
    .filter({ has: page.locator(`a[href*="/posts/check-in/${post.id}"]`) });
  await card.getByText("0/2 approvals", { exact: true }).waitFor();
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${output}/review-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${output}/review-mobile.png` });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await card.getByRole("button", { name: "Review post", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Check-in and comments" });
  async function closeAndCheck(selector: string) {
    await page.evaluate((selector) => {
      const samples: number[] = [];
      (window as unknown as { __motionSamples: number[] }).__motionSamples =
        samples;
      const start = performance.now();
      const sample = () => {
        const element = document.querySelector(selector);
        samples.push(element ? Number(getComputedStyle(element).opacity) : 0);
        if (performance.now() - start < 700) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, selector);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(750);
    const samples = await page.evaluate(
      () =>
        (window as unknown as { __motionSamples: number[] })
          .__motionSamples as number[],
    );
    let hidden = false;
    for (const opacity of samples) {
      if (opacity < 0.02) hidden = true;
      if (hidden)
        assert.ok(opacity < 0.02, `Surface flashed back to ${opacity}`);
    }
    assert.ok(hidden, "Surface never closed");
    assert.equal(await page.locator(selector).count(), 0);
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    if (!(await dialog.isVisible()))
      await card
        .getByRole("button", { name: "Review post", exact: true })
        .click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${output}/dialog-${width}.png` });
    await closeAndCheck('[data-slot="dialog-content"]');
    for (let repeat = 0; repeat < 3; repeat++) {
      await card
        .getByRole("button", { name: "Review post", exact: true })
        .click();
      await page.waitForTimeout(repeat ? 250 : 50);
      await closeAndCheck('[data-slot="dialog-content"]');
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Your account menu", exact: true })
    .click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${output}/menu-1440.png` });
  await closeAndCheck('[data-slot="dropdown-menu-content"]');
  await page.emulateMedia({ reducedMotion: "reduce" });
  await card.getByRole("button", { name: "Review post", exact: true }).click();
  const reducedDuration = await dialog.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).transitionDuration),
  );
  assert.ok(
    reducedDuration < 0.001,
    "Reduced motion must disable the transition",
  );
  await closeAndCheck('[data-slot="dialog-content"]');
  assert.deepEqual(errors, []);
  console.log(
    "Motion-enabled review dialog and account menu close without reappearing, including interrupted opening. Desktop/mobile renders: " +
      output,
  );
} finally {
  await browser.close();
  await db.checkInUpdate.delete({ where: { id: post.id } });
  await db.$disconnect();
}
