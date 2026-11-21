import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const directory = new URL("../prisma/migrations/", import.meta.url);
const target = "20261120190000_everyone_approves_posts";
const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

test("posts need everyone else; existing pending targets, votes and posts are untouched", async () => {
  const db = new PGlite();
  const states = async () =>
    (
      await db.query(
        `SELECT "checkInUpdateId", "requiredApprovals", approved FROM "PostApprovalState" ORDER BY "checkInUpdateId"`,
      )
    ).rows;
  try {
    for (const name of readdirSync(directory)
      .filter((name) => /^\d/.test(name) && name < target)
      .sort())
      await db.exec(sql(name));
    await db.exec(`
      INSERT INTO "User" (id,email,name,"updatedAt") VALUES
        ('owner','owner@test.invalid','Owner',now()),
        ('a','a@test.invalid','A',now()),
        ('b','b@test.invalid','B',now()),
        ('c','c@test.invalid','C',now());
      INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ('circle','circle','Circle',now());
      INSERT INTO "Membership" ("userId","circleId") VALUES ('owner','circle'),('a','circle'),('b','circle'),('c','circle');
      INSERT INTO "CheckIn" (id,"userId","circleId",day,signal,"updatedAt") VALUES ('day','owner','circle',CURRENT_DATE,'YAY',now());
      INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal,journal) VALUES ('before','day','owner','circle',CURRENT_DATE,'YAY','Posted under the half rule');
    `);
    const state = "CheckInUpdate:before";
    await db.exec(
      `INSERT INTO "PostApproval" (id,"stateId","reviewerId",revision,note) VALUES ('vote','${state}','a',0,'Earned vote')`,
    );
    const before = {
      states: await states(),
      votes: (await db.query(`SELECT * FROM "PostApproval" ORDER BY id`)).rows,
      posts: (await db.query(`SELECT * FROM "CheckInUpdate" ORDER BY id`)).rows,
    };
    // Half of four: the pending post was saved with a target of two.
    expect(before.states).toEqual([
      { checkInUpdateId: "before", requiredApprovals: 2, approved: false },
    ]);

    // A failed deployment transaction leaves the old rule in place.
    await db.exec(sql(target).replace(/COMMIT;\s*$/, "ROLLBACK;"));
    await db.exec(
      `INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal) VALUES ('rolled-back','day','owner','circle',CURRENT_DATE,'NAY')`,
    );
    expect((await states()).at(-1)).toMatchObject({ requiredApprovals: 2 });
    await db.exec(`DELETE FROM "CheckInUpdate" WHERE id='rolled-back'`);

    await db.exec(sql(target));
    expect(await states()).toEqual(before.states);
    expect(
      (await db.query(`SELECT * FROM "PostApproval" ORDER BY id`)).rows,
    ).toEqual(before.votes);
    expect(
      (await db.query(`SELECT * FROM "CheckInUpdate" ORDER BY id`)).rows,
    ).toEqual(before.posts);

    // New posts, including inserts from older app versions, need all three others.
    await db.exec(
      `INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal) VALUES ('after','day','owner','circle',CURRENT_DATE,'NAY')`,
    );
    expect(await states()).toEqual([
      { checkInUpdateId: "after", requiredApprovals: 3, approved: false },
      ...before.states,
    ]);

    // Departures lower targets to everyone remaining and keep earned votes.
    await db.exec(
      `INSERT INTO "PostApproval" (id,"stateId","reviewerId",revision,note) VALUES ('vote-after','CheckInUpdate:after','a',0,'Looks good'),('vote-after-b','CheckInUpdate:after','b',0,'Agreed')`,
    );
    await db.exec(
      `DELETE FROM "Membership" WHERE "userId"='c' AND "circleId"='circle'`,
    );
    expect(await states()).toEqual([
      { checkInUpdateId: "after", requiredApprovals: 2, approved: true },
      { checkInUpdateId: "before", requiredApprovals: 2, approved: false },
    ]);
    // Growth never raises a pending target.
    await db.exec(
      `INSERT INTO "Membership" ("userId","circleId") VALUES ('c','circle')`,
    );
    expect((await states()).at(-1)).toMatchObject({ requiredApprovals: 2 });

    // A solo circle verifies on post.
    await db.exec(`
      INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ('solo','solo','Solo',now());
      INSERT INTO "Membership" ("userId","circleId") VALUES ('owner','solo');
      INSERT INTO "CheckIn" (id,"userId","circleId",day,signal,"updatedAt") VALUES ('solo-day','owner','solo',CURRENT_DATE,'YAY',now());
      INSERT INTO "CheckInUpdate" (id,"checkInId","userId","circleId",day,signal) VALUES ('solo-post','solo-day','owner','solo',CURRENT_DATE,'YAY');
    `);
    expect(
      (
        await db.query(
          `SELECT "requiredApprovals", approved FROM "PostApprovalState" WHERE "checkInUpdateId"='solo-post'`,
        )
      ).rows,
    ).toEqual([{ requiredApprovals: 0, approved: true }]);
  } finally {
    await db.close();
  }
});
