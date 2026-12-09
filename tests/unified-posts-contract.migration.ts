import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { directory, expand, populated, rows, sql } from "./legacy-posts-seed";

const target = "20261209060100_unified_posts_contract";

// Expand, then write the way a generation 3 process could during the rollout.
async function rolledOut() {
  const db = await populated();
  await db.exec(sql(expand));
  for (const name of readdirSync(directory)
    .filter((name) => /^\d/.test(name) && name > expand && name < target)
    .sort())
    await db.exec(sql(name));
  await db.exec(`
    INSERT INTO "Commitment" (id,"userId","circleId",day,title,"dueAt",status,"requiredApprovals","updatedAt") VALUES
      ('task3','owner','circle',CURRENT_DATE,'Late reviewed task',now(),'AWAITING_REVIEW',1,now());
    INSERT INTO "Post" (id,kind,"circleId","authorId","requiredApprovals","createdAt") VALUES
      ('proof3','PROOF','circle','owner',1,'2026-12-08T10:00:00Z');
    INSERT INTO "TaskProof" (id,"commitmentId","isLate") VALUES ('proof3','task3',false);
    -- An old process approves proof only on its legacy row.
    UPDATE "TaskProof" SET "reviewStatus"='APPROVED' WHERE id='proof3';
    INSERT INTO "TaskProofReview" (id,"proofId","reviewerId","circleId",decision,note) VALUES
      ('late-review','proof3','peer','circle','APPROVED','Looks right');
    INSERT INTO "SocialReply" (id,"authorId","circleId","reviewId",body,"updatedAt") VALUES
      ('late-review-reply','owner','circle','late-review','Thank you',now());
    INSERT INTO "SocialReply" (id,"authorId","circleId","checkInUpdateId",body,"updatedAt") VALUES
      ('late-update-reply','third','circle','update','Late comment',now());
    INSERT INTO "SocialReply" (id,"authorId","circleId","checkInId",body,"updatedAt") VALUES
      ('late-day-reply','third','circle','quiet-day','Late day comment',now());
    INSERT INTO "PostLike" (id,"userId","circleId","checkInUpdateId") VALUES
      ('late-like','third','circle','update'),
      ('duplicate-like','peer','circle','update');
    INSERT INTO "PostLike" (id,"userId","circleId","reviewId") VALUES
      ('late-review-like','third','circle','late-review');
  `);
  return db;
}

test("unified posts contract rolls back cleanly", async () => {
  const db = await rolledOut();
  try {
    const before = await rows(
      db,
      `SELECT id, "postId" FROM "SocialReply" ORDER BY id`,
    );
    await db.exec(sql(target).replace(/COMMIT;\s*$/, "ROLLBACK;"));
    expect(
      await rows(db, `SELECT id, "postId" FROM "SocialReply" ORDER BY id`),
    ).toEqual(before);
    expect(
      (await rows(db, `SELECT to_regclass('"TaskProofReview"') AS t`))[0],
    ).toEqual({ t: '"TaskProofReview"' });
  } finally {
    await db.close();
  }
});

test("unified posts contract keeps late legacy writes and drops the old shape", async () => {
  const db = await rolledOut();
  try {
    await db.exec(sql(target));

    expect(
      await rows(
        db,
        `SELECT id, "reviewStatus" FROM "Post" WHERE kind = 'PROOF' ORDER BY id`,
      ),
    ).toEqual([
      { id: "proof", reviewStatus: "APPROVED" },
      { id: "proof2", reviewStatus: "CHALLENGED" },
      { id: "proof3", reviewStatus: "APPROVED" },
    ]);
    expect(
      await rows(
        db,
        `SELECT id, "postId", active, decision FROM "PostApproval" WHERE id = 'late-review'`,
      ),
    ).toEqual([
      {
        id: "late-review",
        postId: "proof3",
        active: true,
        decision: "APPROVED",
      },
    ]);
    expect(
      await rows(
        db,
        `SELECT id, "postId", "reviewDecision" FROM "SocialReply"
         WHERE id LIKE 'late%' ORDER BY id`,
      ),
    ).toEqual([
      { id: "late-day-reply", postId: "quiet-day", reviewDecision: null },
      { id: "late-review", postId: "proof3", reviewDecision: "APPROVED" },
      { id: "late-review-reply", postId: "proof3", reviewDecision: null },
      { id: "late-update-reply", postId: "update", reviewDecision: null },
    ]);
    // The quiet legacy day gained a post because it now has a discussion.
    expect(
      await rows(
        db,
        `SELECT kind, "reviewStatus" FROM "Post" WHERE id = 'quiet-day'`,
      ),
    ).toEqual([{ kind: "CHECK_IN", reviewStatus: "APPROVED" }]);
    expect(
      await rows(
        db,
        `SELECT id, "postId", "replyId" FROM "PostLike" ORDER BY id`,
      ),
    ).toEqual([
      { id: "late-like", postId: "update", replyId: null },
      { id: "late-review-like", postId: null, replyId: "late-review" },
      { id: "proof-like", postId: "proof", replyId: null },
      { id: "review-like", postId: null, replyId: "review" },
      { id: "screen-like", postId: "screen", replyId: null },
      { id: "update-like", postId: "update", replyId: null },
    ]);

    // Nothing from the expand migration was lost.
    expect(
      (
        await rows<{ n: number }>(db, `SELECT count(*)::int AS n FROM "Post"`)
      )[0].n,
    ).toBe(8);
    expect(
      (
        await rows<{ n: number }>(
          db,
          `SELECT count(*)::int AS n FROM "SocialReply"`,
        )
      )[0].n,
    ).toBe(11);

    expect(
      await rows(
        db,
        `SELECT table_name FROM information_schema.tables
         WHERE table_name IN ('TaskProofReview', 'PostApprovalState') ORDER BY 1`,
      ),
    ).toEqual([]);
    expect(
      await rows(
        db,
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE (table_name = 'SocialReply' AND column_name IN ('checkInId', 'checkInUpdateId', 'proofId', 'reviewId', 'streakEventId', 'screenTimeSubmissionId'))
            OR (table_name = 'PostLike' AND column_name IN ('proofId', 'checkInUpdateId', 'reviewId', 'streakEventId', 'screenTimeSubmissionId'))
            OR (table_name = 'PostApproval' AND column_name = 'stateId')
            OR (table_name = 'TaskProof' AND column_name IN ('ownerId', 'circleId', 'ownerNote', 'mediaIds', 'submittedAt', 'reviewStatus', 'autoApprovedAt'))
            OR (table_name = 'CheckInUpdate' AND column_name IN ('userId', 'circleId', 'blocker', 'journal', 'mediaIds', 'createdAt'))
            OR (table_name = 'StreakEvent' AND column_name IN ('userId', 'circleId', 'createdAt'))
            OR (table_name = 'ScreenTimeSubmission' AND column_name = 'submittedAt')`,
      ),
    ).toEqual([]);

    // Exactly one target per comment and like; approvals need a post.
    await expect(
      db.exec(
        `INSERT INTO "SocialReply" (id,"authorId","circleId",body,"updatedAt") VALUES ('none','peer','circle','x',now())`,
      ),
    ).rejects.toThrow();
    await expect(
      db.exec(
        `INSERT INTO "PostLike" (id,"userId","circleId") VALUES ('none','peer','circle')`,
      ),
    ).rejects.toThrow();
    await expect(
      db.exec(
        `INSERT INTO "PostApproval" (id,"reviewerId",revision,note) VALUES ('none','peer',0,'x')`,
      ),
    ).rejects.toThrow();

    // Current writers still work, and detail rows still take their post along.
    await db.exec(`
      INSERT INTO "Post" (id,kind,"circleId","authorId","requiredApprovals") VALUES ('new-check','CHECK_IN','circle','owner',2);
      INSERT INTO "CheckInUpdate" (id,"checkInId",day,signal) VALUES ('new-check','day','2026-11-03','YAY');
      INSERT INTO "SocialReply" (id,"authorId","circleId","postId",body,"updatedAt") VALUES ('new-reply','peer','circle','new-check','Hi',now());
      INSERT INTO "PostApproval" (id,"postId","reviewerId",revision,note) VALUES ('new-vote','new-check','peer',0,'Nice');
      DELETE FROM "CheckIn" WHERE id = 'day';`);
    expect(
      await rows(
        db,
        `SELECT id FROM "Post" WHERE id IN ('new-check', 'update') UNION ALL
         SELECT id FROM "SocialReply" WHERE id = 'new-reply'`,
      ),
    ).toEqual([]);
  } finally {
    await db.close();
  }
});
