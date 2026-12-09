import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Page } from "playwright";
import { ACTIVE_CIRCLE_COOKIE } from "@/lib/circle-cookie";
import { dateKey } from "@/lib/time";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

// Proof and posts need everyone else. Until the last member reviews, they stay
// in the feed as pending, and everyone else keeps using the app normally.
const app = "http://localhost:3317";
const output = process.env.PB_SCREENSHOT_DIR;
if (output) await mkdir(output, { recursive: true });
const zone = "America/Phoenix";
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const run = randomUUID().slice(0, 8);
const circleId = `approvals_${run}`;
const people = {
  riley: `riley_${run}`,
  morgan: `morgan_${run}`,
  casey: `casey_${run}`,
};
await db.query(
  'INSERT INTO "Circle" (id, slug, name, "timeZone", "updatedAt") VALUES ($1, $2, $3, $4, now())',
  [circleId, circleId, "Study crew", zone],
);
for (const [name, id] of Object.entries(people)) {
  const display = name[0].toUpperCase() + name.slice(1);
  await db.query(
    `INSERT INTO "User" (id, email, name, initials, "updatedAt")
     VALUES ($1, $2, $3, $4, now())`,
    [id, `${id}@example.invalid`, display, display.slice(0, 2).toUpperCase()],
  );
}
await db.query(
  `INSERT INTO "Membership" ("userId", "circleId", role)
   SELECT unnest($1::text[]), $2, 'MEMBER'`,
  [["demo-you", ...Object.values(people)], circleId],
);
// New posts need every other member's approval.
const checkInId = randomUUID();
await db.query(
  `INSERT INTO "CheckIn" (id, "userId", "circleId", day, signal, "updatedAt")
   VALUES ($1, $2, $3, $4, 'YAY', now())`,
  [checkInId, people.morgan, circleId, dateKey(zone)],
);
await db.query(
  `WITH post AS (
     INSERT INTO "Post" (id, kind, "circleId", "authorId", body, "requiredApprovals", "createdAt")
     VALUES ($1, 'CHECK_IN', $4, $3, $6, 3, now() - interval '5 minutes') RETURNING id
   )
   INSERT INTO "CheckInUpdate" (id, "checkInId", day, signal)
   SELECT id, $2, $5, 'YAY' FROM post`,
  [
    randomUUID(),
    checkInId,
    people.morgan,
    circleId,
    dateKey(zone),
    "Finished the problem set early and went for a walk.",
  ],
);

async function pendingProof(title: string) {
  const taskId = randomUUID();
  const proofId = randomUUID();
  await db.query(
    `INSERT INTO "Commitment" (id, "userId", "circleId", day, title, "dueAt", "requiredApprovals", "proofSubmittedAt", status, "updatedAt")
     VALUES ($1, $2, $3, $4, $5, now() + interval '6 hours', 3, now(), 'AWAITING_REVIEW', now())`,
    [taskId, people.riley, circleId, dateKey(zone), title],
  );
  await db.query(
    `WITH post AS (
       INSERT INTO "Post" (id, kind, "circleId", "authorId", body, "requiredApprovals")
       VALUES ($1, 'PROOF', $4, $3, $5, 3) RETURNING id
     )
     INSERT INTO "TaskProof" (id, "commitmentId", "isLate")
     SELECT id, $2, false FROM post`,
    [proofId, taskId, people.riley, circleId, "Done and submitted."],
  );
  // Reuse the seeded demo proof photo so the card renders like real proof.
  await db.query(
    `INSERT INTO "TaskProofImage" ("proofId", data, "objectKey", "mimeType", "sizeBytes", width, height)
     SELECT $1, data, "objectKey", "mimeType", "sizeBytes", width, height
     FROM "TaskProofImage" WHERE "proofId" = 'demo-proof-0'`,
    [proofId],
  );
  await db.query(
    `INSERT INTO "PostApproval" (id, "postId", "reviewerId", revision, decision, note)
     VALUES ($1, $2, $3, 0, 'APPROVED', 'Nice work')`,
    [randomUUID(), proofId, people.morgan],
  );
  await db.query(
    `INSERT INTO "SocialReply" (id, "postId", "authorId", "circleId", body, "reviewDecision", "updatedAt")
     VALUES ($1, $2, $3, $4, 'Nice work', 'APPROVED', now())`,
    [randomUUID(), proofId, people.morgan, circleId],
  );
  return proofId;
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `${page.url()} overflows by ${overflow}px`);
}

const browser = await launchFixtureBrowser();
try {
  for (const client of ["desktop", "mobile"] as const) {
    const mobile = client === "mobile";
    const proofId = await pendingProof(
      mobile ? "Read two chapters" : "Finish chem lab writeup",
    );
    const ctx = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 960 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    await ctx.request.get("http://localhost:3318/login", { maxRedirects: 0 });
    await ctx.addCookies([
      { name: ACTIVE_CIRCLE_COOKIE, value: circleId, url: app },
    ]);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      // Seeded members have no profile photo, so their avatars 404 to initials.
      if (
        message.type() === "error" &&
        !message.text().startsWith("Failed to load resource")
      )
        errors.push(message.text());
    });
    await page.goto(
      `${app}/posts/proof/${proofId}?${new URLSearchParams({ circle: circleId })}`,
    );
    // Riley needs you, Morgan and Casey. Morgan already approved.
    await page.getByText("1/3 approvals").first().waitFor();
    await settle(page);
    if (output)
      await page.screenshot({
        path: `${output}/${client}-1-before-review.png`,
        fullPage: true,
        animations: "disabled",
      });
    await page
      .getByRole("button", { name: "Review proof", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Proof and comments" });
    await dialog.getByRole("textbox").fill("Checked it, looks complete.");
    await dialog
      .getByRole("button", { name: "Approve & comment", exact: true })
      .click();
    await page.getByText("2/3 approvals").first().waitFor();
    // Casey has not reviewed yet: the proof stays pending in the feed.
    await page.goto(`${app}/feed`);
    await page.getByText("2/3 approvals").first().waitFor();
    await settle(page);
    if (output)
      await page.screenshot({
        path: `${output}/${client}-2-feed-pending.png`,
        fullPage: true,
        animations: "disabled",
      });
    // Morgan's check-in waits in your Review queue until you weigh in.
    await page.goto(`${app}/squad`);
    await page.getByText("0/3 approvals").first().waitFor();
    await settle(page);
    if (output)
      await page.screenshot({
        path: `${output}/${client}-3-review-check-in.png`,
        fullPage: true,
        animations: "disabled",
      });
    const { rows } = await db.query(
      `SELECT p."reviewStatus", c.status FROM "Post" p JOIN "TaskProof" t ON t.id = p.id JOIN "Commitment" c ON c.id = t."commitmentId" WHERE p.id = $1`,
      [proofId],
    );
    assert.deepEqual(rows[0], {
      reviewStatus: "PENDING",
      status: "AWAITING_REVIEW",
    });
    assert.deepEqual(errors, [], `${client} page errors`);
    await ctx.close();
  }
  console.log("Approval browser checks passed.");
} finally {
  await browser.close();
  await db.query('DELETE FROM "Circle" WHERE id = $1', [circleId]);
  await db.query('DELETE FROM "User" WHERE id = ANY($1::text[])', [
    Object.values(people),
  ]);
  await db.end();
}
