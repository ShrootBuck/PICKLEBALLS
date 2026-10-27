import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const directory = new URL("../prisma/migrations/", import.meta.url);
const target = "20261027034200_all_post_approvals";
const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

test("all-post migration preserves history, starts recent check-ins at zero, and supports rollback to older writers", async () => {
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
          (await db.query(`SELECT * FROM "${table}" ORDER BY id`)).rows,
      ),
    );
    // A failed deployment transaction leaves no half-applied state or data loss.
    await db.exec(sql(target).replace(/COMMIT;\s*$/, "ROLLBACK;"));
    expect(
      (await db.query(`SELECT to_regclass('"PostApprovalState"') AS name`))
        .rows,
    ).toEqual([{ name: null }]);
    await db.exec(sql(target));
    for (let i = 0; i < tables.length; i++)
      expect(
        (await db.query(`SELECT * FROM "${tables[i]}" ORDER BY id`)).rows,
      ).toEqual(before[i]);
    expect(
      (
        await db.query(
          `SELECT "checkInUpdateId", "requiredApprovals", approved FROM "PostApprovalState"`,
        )
      ).rows,
    ).toEqual([
      { checkInUpdateId: "recent", requiredApprovals: 1, approved: false },
    ]);
    expect((await db.query('SELECT * FROM "PostApproval"')).rows).toEqual([]);
    // Old code can still insert posts after migration or application rollback.
    await db.exec(
      `INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal) VALUES ('old-writer','day','owner','circle',CURRENT_DATE,'NAY');`,
    );
    expect(
      (
        await db.query(
          `SELECT approved,"requiredApprovals" FROM "PostApprovalState" WHERE "checkInUpdateId"='old-writer'`,
        )
      ).rows,
    ).toEqual([{ approved: false, requiredApprovals: 1 }]);
    await db.exec(`DELETE FROM "CheckInUpdate" WHERE id='old-writer'`);
    expect(
      (await db.query(`SELECT count(*)::int AS count FROM "PostApprovalState"`))
        .rows,
    ).toEqual([{ count: 1 }]);
    expect((await db.query(`SELECT note FROM "TaskProofReview"`)).rows).toEqual(
      [{ note: "Real earned vote" }],
    );
  } finally {
    await db.close();
  }
});
