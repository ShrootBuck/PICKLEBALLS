import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";
import { fixturePaths } from "./fixture-paths";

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
const fixturePhoto = await db.mediaUpload.findFirstOrThrow({
  where: { objectKey: { startsWith: "fixture-screen-1-" } },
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
    mediaIds: [fixturePhoto.id],
    journal:
      "Finished my physics practice and made time for a walk. Feeling good about the progress today.",
    createdAt: new Date(stamp),
  },
});
await db.socialReply.createMany({
  data: [
    {
      authorId: "demo-sam",
      circleId: "demo-circle",
      checkInUpdateId: post.id,
      body: "Nice work getting the practice done!",
    },
    {
      authorId: "demo-jules",
      circleId: "demo-circle",
      checkInUpdateId: post.id,
      body: "A walk sounds like a great way to finish the day.",
    },
  ],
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
  page.on("pageerror", (error) => {
    if (
      process.argv.includes("--webkit") &&
      /^\/localhost:3317\/api\/(?:release|banners|media\/pending|messages\?unread=1|notifications|auth\/get-session) due to access control checks\.$/.test(
        error.message,
      )
    ) {
      // WebKit reports cancelled background reads as cross-origin errors when
      // navigating between fixture pages. Review and reply errors remain fatal.
    } else errors.push(error.message);
  });
  await context.request.get("http://localhost:3318/login");
  await page.goto("http://localhost:3317/squad");
  const card = page
    .locator("article")
    .filter({ has: page.locator(`a[href*="/posts/check-in/${post.id}"]`) });
  await card.getByText("0/3 approvals", { exact: true }).waitFor();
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
  await card.getByRole("button", { name: /Open \d+ comments/ }).click();
  const dialog = page.getByRole("dialog", { name: "Check-in and comments" });
  await dialog.getByText("Nice work getting the practice done!").waitFor();
  await dialog.getByRole("button", { name: "Approve & comment" }).waitFor();
  await dialog.getByRole("button", { name: "Comment only" }).click();
  await dialog.getByRole("textbox").fill("That sounds like a good day.");
  await dialog.getByRole("button", { name: "Comment", exact: true }).click();
  await dialog.getByText("That sounds like a good day.").waitFor();
  assert.equal(
    await db.postApproval.count({
      where: { state: { checkInUpdateId: post.id } },
    }),
    0,
  );
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await dialog
    .getByRole("textbox")
    .fill("Nice work sticking with your plan today.");
  await page.screenshot({ path: `${output}/approve-mobile.png` });
  await dialog.getByRole("button", { name: "View post" }).click();
  await dialog.getByText(/Finished my physics practice/).waitFor();
  await dialog.getByRole("button", { name: "Hide post" }).click();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.screenshot({ path: `${output}/approve-small-mobile.png` });
  const narrowSubmit = await dialog
    .getByRole("button", { name: "Approve & comment" })
    .boundingBox();
  assert.ok(
    narrowSubmit &&
      narrowSubmit.y >= 0 &&
      narrowSubmit.y + narrowSubmit.height <= 568,
    "The response action must stay visible on a small phone.",
  );
  assert.equal(
    await dialog
      .locator('.discussion-response-modes [data-slot="toggle-group-item"]')
      .evaluateAll((buttons) =>
        buttons.some((button) => button.scrollWidth > button.clientWidth),
      ),
    false,
    "Response labels must fit on a small phone.",
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await dialog
    .locator('img[alt="Proof attachment 1"]')
    .evaluate((image) => (image as HTMLImageElement).decode());
  await page.screenshot({ path: `${output}/approve-desktop.png` });
  await dialog.getByRole("button", { name: "Attach", exact: true }).click();
  await dialog.locator('input[type="file"][multiple]').setInputFiles({
    name: "physics.png",
    mimeType: "image/png",
    buffer: Buffer.from(await Bun.file(fixturePaths.proofImage).arrayBuffer()),
  });
  await dialog.getByText("1 of 6 attachments selected").waitFor();
  let attempts = 0;
  let firstIds: string[] = [];
  await page.route("**/api/post-reviews/media", async (route) => {
    attempts++;
    const body = route.request().postDataJSON();
    if (attempts === 1) {
      firstIds = body.mediaIds;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Retry this review." }),
      });
    } else {
      assert.deepEqual(body.mediaIds, firstIds);
      await route.continue();
    }
  });
  await dialog.getByRole("button", { name: "Approve & comment" }).click();
  await dialog.getByText("Retry this review.").waitFor();
  await dialog.getByRole("button", { name: "Approve & comment" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(attempts, 2);
  await page.unroute("**/api/post-reviews/media");
  await card.waitFor({ state: "hidden" });
  await page.goto(`http://localhost:3317/posts/check-in/${post.id}`);
  await page.getByText("1/3 approvals", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Review post", exact: true })
      .count(),
    0,
  );
  const approvalReply = await db.socialReply.findFirstOrThrow({
    where: { checkInUpdateId: post.id, reviewDecision: "APPROVED" },
  });
  assert.deepEqual(approvalReply.mediaIds, firstIds);
  assert.equal(
    (
      await page.request.get(`http://localhost:3317/api/media/${firstIds[0]}`)
    ).status(),
    200,
  );
  const approvalComment = page.locator(`#reply-${approvalReply.id}`);
  await approvalComment.getByText("Approved", { exact: true }).waitFor();
  const [likeResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/likes") &&
        response.request().method() === "PUT",
    ),
    approvalComment.getByRole("button", { name: /^Like comment by/ }).click(),
  ]);
  assert.equal(likeResponse.status(), 200);
  await approvalComment
    .getByRole("button", { name: /^Unlike comment by/ })
    .waitFor();
  assert.equal(
    await db.postLike.count({ where: { replyId: approvalReply.id } }),
    1,
  );
  await page.reload();
  await page.getByText("1/3 approvals", { exact: true }).waitFor();
  await approvalComment.getByText("Approved", { exact: true }).waitFor();
  for (const [name, width, height] of [
    ["desktop", 1440, 1000],
    ["mobile", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await approvalComment.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${output}/approved-check-in-${name}.png` });
  }
  const repliesResponse = await page.request.get(
    `http://localhost:3317/api/replies?targetType=CHECK_IN_UPDATE&targetId=${post.id}`,
  );
  assert.equal(
    (await repliesResponse.json()).replies.find(
      (r: { id: string }) => r.id === approvalReply.id,
    ).reviewDecision,
    "APPROVED",
  );
  await context.request.get("http://localhost:3318/login?user=sam");
  await page.goto(`http://localhost:3317/posts/check-in/${post.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  await dialog.getByText("Nice work sticking with your plan today.").waitFor();
  await page.keyboard.press("Escape");
  const inlineDiscussion = page.locator("#comments");
  await inlineDiscussion
    .getByRole("textbox")
    .fill("Glad the practice went well.");
  await inlineDiscussion
    .getByRole("button", { name: "Approve & comment" })
    .click();
  await inlineDiscussion
    .locator('div[id^="reply-"]:not([id^="reply-thread-"])')
    .filter({ hasText: "Glad the practice went well." })
    .waitFor();
  // Every other member must approve, so two of three is not verified yet.
  await page.getByText("2/3 approvals", { exact: true }).waitFor();
  await context.request.get("http://localhost:3318/login?user=jules");
  await page.goto(`http://localhost:3317/posts/check-in/${post.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  await dialog.getByRole("textbox").fill("Looks like a solid day.");
  await dialog.getByRole("button", { name: "Approve & comment" }).click();
  await dialog
    .locator('div[id^="reply-"]:not([id^="reply-thread-"])')
    .filter({ hasText: "Looks like a solid day." })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.getByText("Verified", { exact: true }).waitFor();
  assert.equal(
    await db.postApproval.count({
      where: { state: { checkInUpdateId: post.id }, active: true },
    }),
    3,
  );
  await context.request.get("http://localhost:3318/login");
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
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  await dialog.getByRole("button", { name: "Challenge", exact: true }).click();
  await dialog
    .getByRole("textbox")
    .fill("Please add the missing context for this check-in.");
  await page.screenshot({ path: `${output}/challenge-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${output}/challenge-mobile.png` });
  await dialog
    .getByRole("button", { name: "Challenge post", exact: true })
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
  await dialog
    .getByText(/Challenged: Please add the missing context/)
    .waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await page
    .locator("#comments")
    .getByText("Challenged", { exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Review post", exact: true })
      .count(),
    0,
  );
  const screenMedia = `i_${randomUUID()}`;
  const weekStart = new Date(
    Date.UTC(1950, 0, 1 + Math.floor(Math.random() * 35_000)),
  );
  await db.mediaUpload.create({
    data: {
      id: screenMedia,
      ownerId: "demo-eddie",
      circleId: "demo-circle",
      objectKey: randomUUID(),
      mimeType: "image/png",
      sizeBytes: 10,
      ready: true,
      claimed: true,
    },
  });
  const screenReading = await db.screenTimeReading.create({
    data: {
      userId: "demo-eddie",
      circleId: "demo-circle",
      mediaId: screenMedia,
      weekStart,
      dailyAverageMinutes: 120,
    },
  });
  const screenTime = await db.screenTimeSubmission.create({
    data: {
      userId: "demo-eddie",
      circleId: "demo-circle",
      weekStart,
      readingId: screenReading.id,
    },
  });
  const screenImage = Buffer.from(
    await Bun.file(fixturePaths.proofImage).arrayBuffer(),
  );
  await page.route(`**/api/media/${screenMedia}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/png",
      body: screenImage,
    }),
  );
  await page.goto(`http://localhost:3317/posts/screen-time/${screenTime.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  const screenDialog = page.getByRole("dialog", {
    name: "Screen time and comments",
  });
  await screenDialog
    .getByRole("textbox")
    .fill("The dates and screen time average match.");
  await screenDialog.getByRole("button", { name: "Approve & comment" }).click();
  await screenDialog
    .locator('div[id^="reply-"]:not([id^="reply-thread-"])')
    .filter({ hasText: "The dates and screen time average match." })
    .waitFor();
  await page.keyboard.press("Escape");
  const screenReply = await db.socialReply.findFirstOrThrow({
    where: {
      screenTimeSubmissionId: screenTime.id,
      reviewDecision: "APPROVED",
    },
  });
  const screenComment = page.locator(`#reply-${screenReply.id}`);
  await screenComment.getByText("Approved", { exact: true }).waitFor();
  await page.reload();
  await screenComment.getByText("Approved", { exact: true }).waitFor();
  for (const [name, width, height] of [
    ["desktop", 1440, 1000],
    ["mobile", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await screenComment.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${output}/approved-screen-time-${name}.png`,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    `Approval queue, desktop/mobile layout, persistence, and verification passed. Screenshots: ${output}`,
  );
} finally {
  await browser.close();
  await db.$disconnect();
}
