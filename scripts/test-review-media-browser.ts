import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";
import { fixturePaths } from "./fixture-paths";

const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const run = randomUUID();
const proofIds = [0, 1, 2].map((i) => `review-media-${run}-${i}`);
for (const id of proofIds) {
  await db.query(
    `INSERT INTO "Commitment" (id,"circleId","userId",day,title,status,"updatedAt","dueAt","requiredApprovals") VALUES ($1,'demo-circle','demo-eddie',CURRENT_DATE,'Check the physics solution','AWAITING_REVIEW',now(),now()+interval '1 day',2)`,
    [id],
  );
  await db.query(
    `WITH post AS (INSERT INTO "Post" (id,kind,"circleId","authorId","requiredApprovals") VALUES ($1,'PROOF','demo-circle','demo-eddie',3) RETURNING id) INSERT INTO "TaskProof" (id,"commitmentId","isLate") SELECT id,$1,false FROM post`,
    [id],
  );
  await db.query(
    `INSERT INTO "TaskProofImage" ("proofId",data,"mimeType","sizeBytes",width,height) SELECT $1,data,"mimeType","sizeBytes",width,height FROM "TaskProofImage" WHERE "proofId"='demo-proof-0'`,
    [id],
  );
}
const browser = await launchFixtureBrowser();
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1000 },
    serviceWorkers: "block",
  });
  const errors: string[] = [];
  await context.request.get("http://localhost:3318/login");
  const file = {
    name: "physics-solution.png",
    mimeType: "image/png",
    buffer: Buffer.from(await Bun.file(fixturePaths.proofImage).arrayBuffer()),
  };
  const legacyId = proofIds.pop();
  const compatibility = await context.request.post(
    "http://localhost:3317/api/post-reviews/media",
    {
      headers: { origin: "http://localhost:3317" },
      data: {
        id: legacyId,
        revision: 0,
        note: "Review from installed iOS",
        decision: "APPROVED",
        mediaIds: [],
      },
    },
  );
  assert.equal(compatibility.status(), 201, await compatibility.text());
  let uploads = 0;
  for (const [index, id] of proofIds.entries()) {
    const page = await context.newPage();
    page.on("pageerror", (error) => {
      if (
        process.argv.includes("--webkit") &&
        error.message ===
          "/localhost:3317/__nextjs_original-stack-frames due to access control checks."
      ) {
        console.warn(
          "WebKit development-overlay stack-frame request was blocked by access control.",
        );
      } else errors.push(error.message);
    });
    page.on("request", (request) => {
      if (
        new URL(request.url()).pathname === "/api/media" &&
        request.method() === "POST"
      )
        uploads++;
    });
    await page.goto(`http://localhost:3317/posts/proof/${id}`);
    await page
      .getByRole("button", { name: "Review proof", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Proof and comments" });
    if (index)
      await dialog
        .getByRole("button", { name: "Challenge", exact: true })
        .click();
    await dialog
      .getByRole("textbox")
      .fill(
        index
          ? "The last step needs the correct units. See the attached correction."
          : "The derivation and units check out. Here is my comparison.",
      );
    await dialog.getByRole("button", { name: "Attach", exact: true }).click();
    await dialog.locator('input[type="file"][multiple]').setInputFiles(file);
    await dialog.getByText("1 of 10 attachments selected").waitFor();
    await dialog
      .getByText("Your response", { exact: true })
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({
      path: `/private/tmp/review-media-${index ? "challenge" : "approval"}-desktop.png`,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => {
      const composer = document.querySelector(
        '[data-slot="dialog-content"] form',
      );
      return composer && composer.getBoundingClientRect().bottom <= innerHeight;
    });
    await dialog
      .getByText("Attach photos or videos", { exact: true })
      .scrollIntoViewIfNeeded();
    const action = await dialog
      .getByRole("button", {
        name: index ? "Challenge post" : "Approve & comment",
        exact: true,
      })
      .boundingBox();
    const composer = await dialog.locator("form").boundingBox();
    assert.ok(
      action &&
        composer &&
        action.y >= composer.y &&
        action.y + action.height <= composer.y + composer.height &&
        action.y + action.height <= 844,
      "The review action should stay visible with attachments open.",
    );
    await page.screenshot({
      path: `/private/tmp/review-media-${index ? "challenge" : "approval"}-mobile.png`,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const endpoint = "**/api/post-reviews";
    let attempts = 0;
    let firstIds: string[] = [];
    await page.route(endpoint, async (route) => {
      attempts++;
      const body = route.request().postDataJSON();
      assert.equal(body.mediaIds.length, 1);
      if (attempts === 1) {
        firstIds = body.mediaIds;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: "Test retry: your files are still attached.",
          }),
        });
      } else {
        assert.deepEqual(body.mediaIds, firstIds);
        await route.continue();
      }
    });
    const submit = dialog.getByRole("button", {
      name: index ? "Challenge post" : "Approve & comment",
      exact: true,
    });
    await submit.click();
    if (index) {
      assert.equal(attempts, 0, "Challenge must wait for confirmation.");
      await dialog
        .getByRole("button", { name: "Confirm challenge", exact: true })
        .click();
    }
    await dialog
      .getByText("Test retry: your files are still attached.")
      .waitFor();
    await dialog
      .getByRole("button", {
        name: index ? "Confirm challenge" : "Approve & comment",
        exact: true,
      })
      .click();
    await dialog
      .locator('[id^="reply-"]:not([id^="reply-thread-"])')
      .filter({
        hasText: index
          ? "The last step needs the correct units. See the attached correction."
          : "The derivation and units check out. Here is my comparison.",
      })
      .waitFor();
    await page.keyboard.press("Escape");
    assert.equal(attempts, 2);
    await page.unroute(endpoint);
    await page.reload();
    const media = page.locator(`img[src*="${firstIds[0]}"]`).first();
    await media.waitFor();
    await media.scrollIntoViewIfNeeded();
    assert.equal(
      (
        await page.request.get(`http://localhost:3317/api/media/${firstIds[0]}`)
      ).status(),
      200,
    );
    await page.screenshot({
      path: `/private/tmp/review-media-${index ? "challenge" : "approval"}-posted-mobile.png`,
    });
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.screenshot({
      path: `/private/tmp/review-media-${index ? "challenge" : "approval"}-posted-desktop.png`,
    });
    await page.close();
  }
  assert.equal(uploads, 2, "Retry must reuse each completed upload.");
  assert.deepEqual(errors, []);
  console.log(
    "Passed: approval/challenge photo upload, confirmation, failed-save retry without reupload, reload persistence, authorized image delivery, desktop/mobile screenshots, no overflow or browser errors.",
  );
} finally {
  await browser.close();
  await db.end();
}
