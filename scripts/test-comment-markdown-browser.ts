import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const proofId = `markdown-${randomUUID()}`;
await db.query(
  `INSERT INTO "Commitment" (id,"circleId","userId",day,title,status,"updatedAt","dueAt","requiredApprovals") VALUES ($1,'demo-circle','demo-eddie',CURRENT_DATE,'Submit U of A','AWAITING_REVIEW',now(),now()+interval '1 day',2)`,
  [proofId],
);
await db.query(
  `WITH post AS (INSERT INTO "Post" (id,kind,"circleId","authorId","requiredApprovals") VALUES ($1,'PROOF','demo-circle','demo-eddie',2) RETURNING id) INSERT INTO "TaskProof" (id,"commitmentId","isLate") SELECT id,$1,false FROM post`,
  [proofId],
);
await db.query(
  `INSERT INTO "TaskProofImage" ("proofId",data,"mimeType","sizeBytes",width,height) SELECT $1,data,"mimeType","sizeBytes",width,height FROM "TaskProofImage" WHERE "proofId"='demo-proof-0'`,
  [proofId],
);
const browser = await launchFixtureBrowser();
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1000 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.request.get("http://localhost:3318/login");
  await page.goto(`http://localhost:3317/posts/proof/${proofId}`);
  await page.getByRole("button", { name: "Review proof", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Proof and comments" });
  const note =
    'eddie you clicked the wrong one! it\'s supposed to say "arizona state university"\n\n~~bear down~~ **forks up**';
  await dialog.getByRole("textbox").fill(note);
  await dialog.locator("img").evaluateAll(async (images) => {
    await Promise.all(
      images.map((image) =>
        (image as HTMLImageElement).decode().catch(() => {}),
      ),
    );
  });
  await page.screenshot({
    path: "/private/tmp/comment-markdown-review-desktop.png",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole("textbox").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/private/tmp/comment-markdown-review-mobile.png",
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await dialog
    .getByRole("button", { name: "Approve & comment", exact: true })
    .click();
  await dialog
    .locator('[id^="reply-"]:not([id^="reply-thread-"]) del')
    .waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator('[id^="reply-"]:not([id^="reply-thread-"]) del').waitFor();
  assert.equal(
    await page
      .locator('[id^="reply-"]:not([id^="reply-thread-"]) del')
      .innerText(),
    "bear down",
  );

  const composer = page.getByRole("textbox");
  const body =
    "**Looks good** *Eddie*\n\n~~wrong campus~~ forks up\n\n- Submitted\n- Confirmed\n\n[Application](https://example.com) and `done`";
  await composer.fill(body);
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/replies") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const { reply } = await (await saved).json();
  assert.equal(reply.body, body);
  await page.reload();
  const row = page.locator(`#reply-${reply.id}`);
  await row.locator("del").waitFor();
  assert.equal(await row.locator("strong").innerText(), "Looks good");
  assert.equal(await row.locator("li").count(), 2);
  await row.getByRole("button", { name: /^Options for / }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  assert.equal(await row.getByRole("textbox").inputValue(), body);
  await row.getByRole("textbox").fill(`${body}\n\n**Edited**`);
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await row.getByRole("textbox").waitFor({ state: "hidden" });
  await page.reload();
  await row.getByText("Edited", { exact: true }).waitFor();
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/private/tmp/comment-markdown-posted-mobile.png",
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.screenshot({
    path: "/private/tmp/comment-markdown-posted-desktop.png",
  });
  assert.deepEqual(errors, []);
  console.log(
    "Passed: Markdown proof approval, posted comment, reload persistence, raw-text editing, mobile layout, and desktop/mobile screenshots.",
  );
} finally {
  await browser.close();
  await db.end();
}
