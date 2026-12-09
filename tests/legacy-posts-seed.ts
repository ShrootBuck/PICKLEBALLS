import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

// Shared by the unified posts expand and contract migration tests.
export const directory = new URL("../prisma/migrations/", import.meta.url);
export const expand = "20261208190000_unified_posts";
export const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

// A database just before the expand migration, with every kind of legacy post,
// comment, like, review, report and pending review.
export async function populated() {
  const db = new PGlite();
  for (const name of readdirSync(directory)
    .filter((name) => /^\d/.test(name) && name < expand)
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

export const rows = async <T = Record<string, unknown>>(
  db: PGlite,
  query: string,
): Promise<T[]> => (await db.query<T>(query)).rows;
