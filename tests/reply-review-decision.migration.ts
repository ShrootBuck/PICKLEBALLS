import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const directory = new URL("../prisma/migrations/", import.meta.url);
const target = "20261103215154_reply_review_decision";
const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

test("review labels preserve comments and likes, backfill edited history, and support older writers", async () => {
  const db = new PGlite();
  try {
    for (const name of readdirSync(directory)
      .filter((n) => /^\d/.test(n) && n < target)
      .sort())
      await db.exec(sql(name));
    await db.exec(`
      INSERT INTO "User" (id,email,name,"updatedAt") VALUES ('owner','owner@test.invalid','Owner',now()),('peer','peer@test.invalid','Peer',now());
      INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ('circle','circle','Circle',now());
      INSERT INTO "Membership" ("userId","circleId") VALUES ('owner','circle'),('peer','circle');
      INSERT INTO "CheckIn" (id,"userId","circleId",day,signal,"updatedAt") VALUES ('day','owner','circle',CURRENT_DATE,'YAY',now());
      INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal) VALUES ('post','day','owner','circle',CURRENT_DATE,'YAY');
      BEGIN;
      INSERT INTO "PostApproval" (id,"stateId","reviewerId",revision,note) SELECT 'approval',id,'peer',0,'Great work' FROM "PostApprovalState" WHERE "checkInUpdateId"='post';
      INSERT INTO "SocialReply" (id,"authorId","circleId","checkInUpdateId",body,"updatedAt") VALUES ('review','peer','circle','post','Great work',now());
      COMMIT;
      UPDATE "SocialReply" SET body='Edited review', "updatedAt"=now() WHERE id='review';
      INSERT INTO "SocialReply" (id,"authorId","circleId","checkInUpdateId",body,"createdAt","updatedAt") VALUES ('ordinary','peer','circle','post','Great work',now()+interval '1 second',now());
      INSERT INTO "PostLike" (id,"userId","circleId","replyId") VALUES ('like','owner','circle','review');
    `);
    const before = (
      await db.query<Record<string, unknown>>(
        'SELECT * FROM "SocialReply" ORDER BY id',
      )
    ).rows;
    await db.exec(sql(target).replace(/COMMIT;\s*$/, "ROLLBACK;"));
    expect(
      (
        await db.query<Record<string, unknown>>(
          'SELECT * FROM "SocialReply" ORDER BY id',
        )
      ).rows,
    ).toEqual(before);
    await db.exec(sql(target));
    const after = (
      await db.query<Record<string, unknown>>(
        'SELECT * FROM "SocialReply" ORDER BY id',
      )
    ).rows;
    expect(after.map(({ reviewDecision, ...row }) => row)).toEqual(before);
    expect(after.map((row) => row.reviewDecision)).toEqual([null, "APPROVED"]);
    expect((await db.query('SELECT id FROM "PostLike"')).rows).toEqual([
      { id: "like" },
    ]);
    await db.exec(`
      INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal) VALUES ('new-post','day','owner','circle',CURRENT_DATE,'YAY');
      BEGIN;
      INSERT INTO "PostApproval" (id,"stateId","reviewerId",revision,note,decision,active) SELECT 'challenge',id,'peer',0,'Needs context','CHALLENGED',false FROM "PostApprovalState" WHERE "checkInUpdateId"='new-post';
      INSERT INTO "SocialReply" (id,"authorId","circleId","checkInUpdateId",body,"updatedAt") VALUES ('old-writer','peer','circle','new-post','Challenged: Needs context',now());
      COMMIT;
    `);
    expect(
      (
        await db.query(
          `SELECT "reviewDecision" FROM "SocialReply" WHERE id='old-writer'`,
        )
      ).rows,
    ).toEqual([{ reviewDecision: "CHALLENGED" }]);
  } finally {
    await db.close();
  }
});
