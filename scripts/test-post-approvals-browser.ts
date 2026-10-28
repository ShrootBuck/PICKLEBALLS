import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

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
const post = await db.checkInUpdate.create({
  data: {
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
  },
});
const output = "/private/tmp/pb-post-approvals";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://localhost:3318/login");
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
  const dialog = page.getByRole("dialog", { name: "Review this post" });
  await dialog
    .getByRole("textbox")
    .fill("Nice work sticking with your plan today.");
  await page.screenshot({ path: `${output}/approve-mobile.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: `${output}/approve-desktop.png` });
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await card.waitFor({ state: "hidden" });
  await page.goto(`http://localhost:3317/posts/check-in/${post.id}`);
  await page.getByText("1/2 approvals", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Review post", exact: true })
      .count(),
    0,
  );
  await page.reload();
  await page.getByText("1/2 approvals", { exact: true }).waitFor();
  await page.goto("http://localhost:3318/login?user=sam");
  await page.goto(`http://localhost:3317/posts/check-in/${post.id}`);
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  await dialog.getByRole("textbox").fill("Glad the practice went well.");
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("Verified", { exact: true }).waitFor();
  assert.equal(
    await db.postApproval.count({
      where: { state: { checkInUpdateId: post.id }, active: true },
    }),
    2,
  );
  await page.goto("http://localhost:3318/login");
  const challengedPost = await db.checkInUpdate.create({
    data: {
      checkInId: checkIn.id,
      userId: "demo-eddie",
      circleId: "demo-circle",
      day: checkIn.day,
      signal: "YAY",
      journal: "Finished my physics practice and made time for a walk.",
      createdAt: new Date(),
    },
  });
  await page.goto(`http://localhost:3317/posts/check-in/${challengedPost.id}`);
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  await dialog.getByRole("button", { name: "Challenge", exact: true }).click();
  await dialog
    .getByRole("textbox")
    .fill("Please add the missing context for this check-in.");
  await page.screenshot({ path: `${output}/challenge-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${output}/challenge-mobile.png` });
  await dialog
    .getByRole("button", { name: "Challenge it", exact: true })
    .click();
  assert.equal(
    (
      await db.postApprovalState.findUniqueOrThrow({
        where: { checkInUpdateId: challengedPost.id },
      })
    ).challenged,
    false,
  );
  await dialog
    .getByRole("button", { name: "Confirm challenge", exact: true })
    .click();
  await dialog.waitFor({ state: "hidden" });
  await page.reload();
  await page.getByText("Challenged", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Review post", exact: true })
      .count(),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    `Approval queue, desktop/mobile layout, persistence, and verification passed. Screenshots: ${output}`,
  );
} finally {
  await browser.close();
  await db.$disconnect();
}
