import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const directory = new URL("../prisma/migrations/", import.meta.url);
const target = "20261208190000_unified_posts";
const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

async function populated() {
  const db = new PGlite();
  for (const name of readdirSync(directory)
    .filter((name) => /^\d/.test(name) && name < target)
    .sort())
    await db.exec(sql(name));
  await db.exec(`
    INSERT INTO "User" (id,email,name,"updatedAt") VALUES
      ('owner','owner@test.invalid','Owner',now()),
      ('peer','peer@test.invalid','Peer',now()),
      ('third','third@test.invalid','Third',now());
    INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ('circle','circle','Circle',now());
    INSERT INTO "Membership" ("userId","circleId") VALUES ('owner','circle'),('peer','circle'),('third','circle');
    INSERT INTO "MediaUpload" (id,"ownerId","circleId","mimeType","sizeBytes","objectKey",ready,claimed) VALUES
      ('screenshot','owner','circle','image/png',10,'screenshot',true,true);

    INSERT INTO "Commitment" (id,"userId","circleId",day,title,"dueAt",status,"requiredApprovals","updatedAt") VALUES
      ('task','owner','circle',CURRENT_DATE,'Verified task',now(),'VERIFIED',1,now()),
      ('task2','owner','circle',CURRENT_DATE,'Challenged task',now(),'OPEN',2,now());
    INSERT INTO "TaskProof" (id,"commitmentId","ownerId","circleId","ownerNote","mediaIds","submittedAt","isLate","reviewStatus") VALUES
      ('proof','task','owner','circle','My work',ARRAY['photo'],'2026-11-01T10:00:00Z',false,'APPROVED'),
      ('proof2','task2','owner','circle',NULL,ARRAY[]::text[],'2026-11-02T10:00:00Z',true,'CHALLENGED');
    INSERT INTO "TaskProofReview" (id,"proofId","reviewerId","circleId",decision,note,"mediaIds","createdAt") VALUES
      ('review','proof','peer','circle','APPROVED','Nice work',ARRAY['review-photo'],'2026-11-01T11:00:00Z'),
      ('challenge','proof2','peer','circle','CHALLENGED','Challenged: Too blurry','{}','2026-11-02T11:00:00Z'),
      ('orphan','proof2',NULL,'circle','APPROVED','From a deleted account','{}','2026-11-02T10:30:00Z');
    INSERT INTO "SocialReply" (id,"authorId","circleId","reviewId",body,"updatedAt") VALUES
      ('review-reply','owner','circle','review','Thanks',now());
    INSERT INTO "SocialReply" (id,"authorId","circleId","proofId",body,"updatedAt") VALUES
      ('proof-reply','third','circle','proof','Great',now());
    INSERT INTO "PostLike" (id,"userId","circleId","proofId") VALUES ('proof-like','peer','circle','proof');
    INSERT INTO "PostLike" (id,"userId","circleId","reviewId") VALUES
      ('review-like','owner','circle','review'),('orphan-like','owner','circle','orphan');

    INSERT INTO "CheckIn" (id,"userId","circleId",day,signal,"updatedAt","createdAt") VALUES
      ('day','owner','circle','2026-11-03','YAY',now(),'2026-11-03T08:00:00Z'),
      ('old-day','owner','circle','2026-08-01','NAY',now(),'2026-08-01T18:00:00Z'),
      ('quiet-day','owner','circle','2026-08-02','YAY',now(),'2026-08-02T18:00:00Z');
    UPDATE "CheckIn" SET blocker='Stuck on math' WHERE id='old-day';
    INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal,journal,"mediaIds","createdAt") VALUES
      ('update','day','owner','circle','2026-11-03','YAY','Good morning',ARRAY['mood-photo'],'2026-11-03T08:00:00Z');
    INSERT INTO "PostApproval" (id,"stateId","reviewerId",revision,note)
      SELECT 'vote', id, 'peer', 0, 'Glad to hear it' FROM "PostApprovalState" WHERE "checkInUpdateId"='update';
    INSERT INTO "SocialReply" (id,"authorId","circleId","checkInUpdateId",body,"updatedAt") VALUES
      ('update-reply','peer','circle','update','Nice',now());
    INSERT INTO "SocialReply" (id,"authorId","circleId","checkInId",body,"updatedAt") VALUES
      ('day-reply','peer','circle','old-day','Hang in there',now());
    INSERT INTO "PostLike" (id,"userId","circleId","checkInUpdateId") VALUES ('update-like','peer','circle','update');

    INSERT INTO "Streak" (id,"userId","circleId",title,kind,visibility,"updatedAt") VALUES
      ('shared','owner','circle','Read daily','BUILD','CIRCLE',now()),
      ('private','owner','circle','Secret','QUIT','PRIVATE',now());
    INSERT INTO "StreakEvent" (id,"streakId","userId","circleId",kind,count,"dedupeKey") VALUES
      ('event','shared','owner','circle','STARTED',0,'start'),
      ('stray','private','owner','circle','STARTED',0,'start');
    INSERT INTO "SocialReply" (id,"authorId","circleId","streakEventId",body,"updatedAt") VALUES
      ('event-reply','peer','circle','event','Go for it',now());

    INSERT INTO "ScreenTimeReading" (id,"userId","circleId","mediaId","weekStart","dailyAverageMinutes") VALUES
      ('reading','owner','circle','screenshot','2026-11-02',95);
    INSERT INTO "ScreenTimeSubmission" (id,"userId","circleId","weekStart","readingId","submittedAt","updatedAt") VALUES
      ('screen','owner','circle','2026-11-02','reading','2026-11-09T09:00:00Z',now());
    INSERT INTO "PostLike" (id,"userId","circleId","screenTimeSubmissionId") VALUES ('screen-like','peer','circle','screen');

    INSERT INTO "ContentReport" (id,"circleId","reporterId","authorId","targetKind","targetId",reason) VALUES
      ('report-review','circle','owner','peer','review','review','spam'),
      ('report-check-in','circle','peer','owner','check-in','update','spam'),
      ('report-task','circle','peer','owner','task','task','spam');
    INSERT INTO "PendingMediaPost" (id,"ownerId","circleId",kind,input,"mediaIds") VALUES
      ('pending','third','circle','proof-review','{"proofId":"proof","decision":"APPROVED","note":"Late look"}',ARRAY['clip']);
  `);
  return db;
}

const rows = async <T = Record<string, unknown>>(
  db: PGlite,
  query: string,
): Promise<T[]> => (await db.query<T>(query)).rows;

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
