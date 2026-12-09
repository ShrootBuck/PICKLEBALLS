import { expect, test } from "bun:test";
import { populated, rows, sql, expand as target } from "./legacy-posts-seed";

test("unified posts migration rolls back cleanly", async () => {
  const db = await populated();
  try {
    await db.exec(sql(target).replace(/COMMIT;\s*$/, "ROLLBACK;"));
    expect((await rows(db, `SELECT to_regclass('"Post"') AS post`))[0]).toEqual(
      { post: null },
    );
    expect(await rows(db, `SELECT id FROM "StreakEvent" ORDER BY id`)).toEqual([
      { id: "event" },
      { id: "stray" },
    ]);
  } finally {
    await db.close();
  }
});

test("unified posts migration moves every post, comment, like, verdict and report", async () => {
  const db = await populated();
  try {
    const before: Record<string, unknown[]> = Object.fromEntries(
      await Promise.all(
        ["TaskProof", "ScreenTimeSubmission", "Commitment", "CheckIn"].map(
          async (table) => [
            table,
            await rows(db, `SELECT id FROM "${table}" ORDER BY id`),
          ],
        ),
      ),
    );
    await db.exec(sql(target));
    for (const [table, ids] of Object.entries(before))
      expect<unknown[]>(
        await rows(db, `SELECT id FROM "${table}" ORDER BY id`),
      ).toEqual(ids);

    expect(
      await rows(
        db,
        `SELECT id, kind, "authorId", body, "mediaIds", "createdAt", "reviewStatus", "requiredApprovals", revision
         FROM "Post" ORDER BY id`,
      ),
    ).toEqual([
      {
        id: "event",
        kind: "STREAK",
        authorId: "owner",
        body: null,
        mediaIds: [],
        createdAt: expect.any(Date),
        reviewStatus: "PENDING",
        requiredApprovals: 2,
        revision: 0,
      },
      {
        id: "old-day",
        kind: "CHECK_IN",
        authorId: "owner",
        body: "Stuck on math",
        mediaIds: [],
        createdAt: new Date("2026-08-01T18:00:00Z"),
        reviewStatus: "APPROVED",
        requiredApprovals: 0,
        revision: 0,
      },
      {
        id: "proof",
        kind: "PROOF",
        authorId: "owner",
        body: "My work",
        mediaIds: ["photo"],
        createdAt: new Date("2026-11-01T10:00:00Z"),
        reviewStatus: "APPROVED",
        requiredApprovals: 1,
        revision: 0,
      },
      {
        id: "proof2",
        kind: "PROOF",
        authorId: "owner",
        body: null,
        mediaIds: [],
        createdAt: new Date("2026-11-02T10:00:00Z"),
        reviewStatus: "CHALLENGED",
        requiredApprovals: 2,
        revision: 0,
      },
      {
        id: "screen",
        kind: "SCREEN_TIME",
        authorId: "owner",
        body: null,
        mediaIds: ["screenshot"],
        createdAt: new Date("2026-11-09T09:00:00Z"),
        reviewStatus: "PENDING",
        requiredApprovals: 2,
        revision: 0,
      },
      {
        id: "update",
        kind: "CHECK_IN",
        authorId: "owner",
        body: "Good morning",
        mediaIds: ["mood-photo"],
        createdAt: new Date("2026-11-03T08:00:00Z"),
        reviewStatus: "PENDING",
        requiredApprovals: 2,
        revision: 0,
      },
    ]);
    // Private streaks never post, and quiet legacy days stay plain days.
    expect(await rows(db, `SELECT id FROM "StreakEvent"`)).toEqual([
      { id: "event" },
    ]);
    expect(
      await rows(db, `SELECT id, "checkInId" FROM "CheckInUpdate" ORDER BY id`),
    ).toEqual([
      { id: "old-day", checkInId: "old-day" },
      { id: "update", checkInId: "day" },
    ]);

    expect(
      await rows(
        db,
        `SELECT id, "postId", "reviewerId", active, decision, note FROM "PostApproval" ORDER BY id`,
      ),
    ).toEqual([
      {
        id: "challenge",
        postId: "proof2",
        reviewerId: "peer",
        active: false,
        decision: "CHALLENGED",
        note: "Challenged: Too blurry",
      },
      {
        id: "orphan",
        postId: "proof2",
        reviewerId: null,
        active: true,
        decision: "APPROVED",
        note: "From a deleted account",
      },
      {
        id: "review",
        postId: "proof",
        reviewerId: "peer",
        active: true,
        decision: "APPROVED",
        note: "Nice work",
      },
      {
        id: "vote",
        postId: "update",
        reviewerId: "peer",
        active: true,
        decision: "APPROVED",
        note: "Glad to hear it",
      },
    ]);

    expect(
      await rows(
        db,
        `SELECT id, "postId", body, "reviewDecision", "mediaIds" FROM "SocialReply" ORDER BY id`,
      ),
    ).toEqual([
      {
        id: "challenge",
        postId: "proof2",
        body: "Too blurry",
        reviewDecision: "CHALLENGED",
        mediaIds: [],
      },
      {
        id: "day-reply",
        postId: "old-day",
        body: "Hang in there",
        reviewDecision: null,
        mediaIds: [],
      },
      {
        id: "event-reply",
        postId: "event",
        body: "Go for it",
        reviewDecision: null,
        mediaIds: [],
      },
      {
        id: "proof-reply",
        postId: "proof",
        body: "Great",
        reviewDecision: null,
        mediaIds: [],
      },
      {
        id: "review",
        postId: "proof",
        body: "Nice work",
        reviewDecision: "APPROVED",
        mediaIds: ["review-photo"],
      },
      {
        id: "review-reply",
        postId: "proof",
        body: "Thanks",
        reviewDecision: null,
        mediaIds: [],
      },
      {
        id: "update-reply",
        postId: "update",
        body: "Nice",
        reviewDecision: null,
        mediaIds: [],
      },
    ]);

    expect(
      await rows(
        db,
        `SELECT id, "postId", "replyId" FROM "PostLike" ORDER BY id`,
      ),
    ).toEqual([
      { id: "proof-like", postId: "proof", replyId: null },
      { id: "review-like", postId: null, replyId: "review" },
      { id: "screen-like", postId: "screen", replyId: null },
      { id: "update-like", postId: "update", replyId: null },
    ]);
    expect(
      await rows(
        db,
        `SELECT id, "targetKind", "targetId" FROM "ContentReport" ORDER BY id`,
      ),
    ).toEqual([
      { id: "report-check-in", targetKind: "post", targetId: "update" },
      { id: "report-review", targetKind: "reply", targetId: "review" },
      { id: "report-task", targetKind: "task", targetId: "task" },
    ]);
    expect(
      await rows(db, `SELECT kind, input FROM "PendingMediaPost"`),
    ).toEqual([
      {
        kind: "post-review",
        input: {
          id: "proof",
          revision: 0,
          decision: "APPROVED",
          note: "Late look",
        },
      },
    ]);

    // New writes name exactly one target; verdicts respect settled posts.
    await expect(
      db.exec(
        `INSERT INTO "SocialReply" (id,"authorId","circleId","postId","commitmentId",body,"updatedAt") VALUES ('two','peer','circle','proof','task','x',now())`,
      ),
    ).rejects.toThrow();
    await expect(
      db.exec(
        `INSERT INTO "PostApproval" (id,"postId","reviewerId",revision,note) VALUES ('late','proof2','third',0,'x')`,
      ),
    ).rejects.toThrow("already has a verdict");
    await db.exec(
      `UPDATE "Post" SET "reviewStatus"='APPROVED' WHERE id='proof2'`,
    );
    expect(
      await rows(db, `SELECT "reviewStatus" FROM "Post" WHERE id='proof2'`),
    ).toEqual([{ reviewStatus: "CHALLENGED" }]);

    // Detail rows and posts leave together, with nothing unrelated.
    await db.exec(`DELETE FROM "Commitment" WHERE id='task'`);
    await db.exec(`DELETE FROM "ScreenTimeReading" WHERE id='reading'`);
    expect(await rows(db, `SELECT id FROM "Post" ORDER BY id`)).toEqual([
      { id: "event" },
      { id: "old-day" },
      { id: "proof2" },
      { id: "update" },
    ]);
    expect(await rows(db, `SELECT id FROM "SocialReply" ORDER BY id`)).toEqual([
      { id: "challenge" },
      { id: "day-reply" },
      { id: "event-reply" },
      { id: "update-reply" },
    ]);
  } finally {
    await db.close();
  }
});
