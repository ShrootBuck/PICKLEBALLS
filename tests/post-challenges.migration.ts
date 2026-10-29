import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const directory = new URL("../prisma/migrations/", import.meta.url);
const target = "20261028161553_post_challenges_and_auto_approval";
const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

test("review migration preserves populated history, supports rollback and guards old writers", async () => {
  const db = new PGlite();
  try {
    for (const name of readdirSync(directory)
      .filter((name) => /^\d/.test(name) && name < target)
      .sort())
      await db.exec(sql(name));
    await db.exec(`
      INSERT INTO "User" (id,email,name,"updatedAt") VALUES ('owner','owner@test.invalid','Owner',now()),('peer','peer@test.invalid','Peer',now());
      INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ('circle','circle','Circle',now());
      INSERT INTO "Membership" ("userId","circleId") VALUES ('owner','circle'),('peer','circle');
      INSERT INTO "CheckIn" (id,"userId","circleId",day,signal,"updatedAt") VALUES ('day','owner','circle',CURRENT_DATE,'YAY',now());
      INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal,journal,"mediaIds") VALUES ('recent','day','owner','circle',CURRENT_DATE,'YAY','Keep my check-in',ARRAY['photo']);
      INSERT INTO "SocialReply" (id,"authorId","circleId","checkInUpdateId",body,"updatedAt") VALUES ('reply','peer','circle','recent','Keep this discussion',now());
      INSERT INTO "PostLike" (id,"userId","circleId","checkInUpdateId") VALUES ('like','peer','circle','recent');
      INSERT INTO "Commitment" (id,"userId","circleId",day,title,"dueAt",status,"requiredApprovals","updatedAt") VALUES ('task','owner','circle',CURRENT_DATE,'Keep verified task',now(),'VERIFIED',1,now());
      INSERT INTO "TaskProof" (id,"commitmentId","ownerId","circleId","isLate","reviewStatus") VALUES ('proof','task','owner','circle',false,'APPROVED');
      INSERT INTO "TaskProofReview" (id,"proofId","reviewerId","circleId",decision,note) VALUES ('vote','proof','peer','circle','APPROVED','Real earned vote');
    `);
    const tables = [
      "CheckInUpdate",
      "SocialReply",
      "PostLike",
      "Commitment",
      "TaskProof",
      "TaskProofReview",
    ];
    const before = await Promise.all(
      tables.map(
        async (table) =>
          (
            await db.query<Record<string, unknown>>(
              `SELECT * FROM "${table}" ORDER BY id`,
            )
          ).rows,
      ),
    );
    const stateBefore = (await db.query('SELECT * FROM "PostApprovalState"'))
      .rows;
    await db.exec(sql(target).replace(/COMMIT;\s*$/, "ROLLBACK;"));
    expect((await db.query('SELECT * FROM "PostApprovalState"')).rows).toEqual(
      stateBefore,
    );
    await db.exec(sql(target));
    for (let i = 0; i < tables.length; i++)
      expect(
        (await db.query(`SELECT * FROM "${tables[i]}" ORDER BY id`)).rows,
      ).toEqual(
        before[i].map((row) =>
          tables[i] === "TaskProof" ? { ...row, autoApprovedAt: null } : row,
        ),
      );
    const state = (
      await db.query<{ reviewStartedAt: Date }>(
        'SELECT * FROM "PostApprovalState"',
      )
    ).rows[0];
    expect(state).toMatchObject({
      challenged: false,
      autoApprovedAt: null,
      approved: false,
    });
    expect(state.reviewStartedAt).toEqual(
      (
        await db.query<{ createdAt: Date }>(
          'SELECT "createdAt" FROM "CheckInUpdate"',
        )
      ).rows[0].createdAt,
    );
    await db.exec(`UPDATE "PostApprovalState" SET challenged=true WHERE "checkInUpdateId"='recent';
      DELETE FROM "Membership" WHERE "userId"='peer';`);
    expect(
      (await db.query('SELECT approved, challenged FROM "PostApprovalState"'))
        .rows,
    ).toEqual([{ approved: false, challenged: true }]);
    await expect(
      db.exec(
        `INSERT INTO "PostApproval" (id,"stateId","reviewerId",revision,note) VALUES ('old-vote','CheckInUpdate:recent','peer',0,'Old writer')`,
      ),
    ).rejects.toThrow();
    await db.exec(
      `INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal) VALUES ('old-writer','day','owner','circle',CURRENT_DATE,'NAY');`,
    );
    expect(
      (
        await db.query(
          `SELECT challenged,"autoApprovedAt" FROM "PostApprovalState" WHERE "checkInUpdateId"='old-writer'`,
        )
      ).rows,
    ).toEqual([{ challenged: false, autoApprovedAt: null }]);
  } finally {
    await db.close();
  }
});
