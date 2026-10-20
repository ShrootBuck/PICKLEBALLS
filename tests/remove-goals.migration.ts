import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const target = "20261020013040_remove_goals";
const directory = new URL("../prisma/migrations/", import.meta.url);
const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

test("removing populated goals is atomic and preserves tasks, proof, reviews, and work sessions", async () => {
  const db = new PGlite();
  try {
    for (const name of readdirSync(directory)
      .filter((name) => /^\d/.test(name) && name < target)
      .sort())
      await db.exec(sql(name));

    await db.exec(`
      INSERT INTO "User" (id, email, name, "updatedAt") VALUES
        ('owner', 'owner@example.invalid', 'Owner', now()),
        ('peer', 'peer@example.invalid', 'Peer', now());
      INSERT INTO "Circle" (id, slug, name, "updatedAt") VALUES
        ('circle', 'circle', 'Circle', now()),
        ('other', 'other', 'Other circle', now());
      INSERT INTO "Membership" ("userId", "circleId") VALUES
        ('owner', 'circle'), ('peer', 'circle'), ('owner', 'other');
      INSERT INTO "Goal" (id, "userId", "circleId", title, status, "updatedAt") VALUES
        ('active', 'owner', 'circle', 'Active goal', 'ACTIVE', now()),
        ('completed', 'owner', 'circle', 'Completed goal', 'COMPLETED', now()),
        ('archived', 'owner', 'other', 'Archived goal', 'ARCHIVED', now());
      INSERT INTO "GoalMilestone" (id, "goalId", title, position, "completedAt") VALUES
        ('step', 'active', 'Open step', 0, NULL),
        ('done', 'completed', 'Completed step', 0, now());
      INSERT INTO "Commitment" (id, "userId", "circleId", day, title, "dueAt", status, "goalId", "updatedAt") VALUES
        ('active-task', 'owner', 'circle', '2026-10-19', 'Keep active task', '2026-10-20', 'OPEN', 'active', now()),
        ('verified-task', 'owner', 'circle', '2026-10-19', 'Keep verified task', '2026-10-20', 'VERIFIED', 'completed', now()),
        ('other-task', 'owner', 'other', '2026-10-19', 'Keep other circle task', '2026-10-20', 'MISSED', 'archived', now()),
        ('unlinked-task', 'peer', 'circle', '2026-10-19', 'Keep unlinked task', '2026-10-20', 'OPEN', NULL, now());
      INSERT INTO "TaskProof" (id, "commitmentId", "ownerId", "circleId", "startedAt", "completedAt", "isLate", "reviewStatus") VALUES
        ('proof', 'verified-task', 'owner', 'circle', '2026-10-19', '2026-10-19 01:00', false, 'APPROVED');
      INSERT INTO "TaskProofReview" (id, "proofId", "reviewerId", "circleId", decision, note) VALUES
        ('review', 'proof', 'peer', 'circle', 'APPROVED', 'Keep review');
      INSERT INTO "SocialReply" (id, "authorId", "circleId", "proofId", body, "updatedAt") VALUES
        ('reply', 'peer', 'circle', 'proof', 'Keep discussion', now());
      INSERT INTO "WorkSession" (id, "userId", "circleId", "commitmentId", "runningUserId", "updatedAt") VALUES
        ('timer', 'owner', 'circle', 'active-task', 'owner', now());
    `);

    const snapshot = async () => {
      const { rows: tables } = await db.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'
         AND tablename NOT IN ('Goal', 'GoalMilestone') ORDER BY tablename`,
      );
      const result: Record<string, unknown> = {};
      for (const { tablename } of tables) {
        const table = `"${tablename.replaceAll('"', '""')}"`;
        result[tablename] = (
          await db.query(
            `SELECT to_jsonb(t) - 'goalId' AS data FROM ${table} t ORDER BY (to_jsonb(t) - 'goalId')::text`,
          )
        ).rows;
      }
      return result;
    };
    const before = await snapshot();

    // Fail after the column drop to prove the transaction restores earlier DDL.
    await db.exec('CREATE VIEW goal_dependency AS SELECT id FROM "Goal"');
    await expect(db.exec(sql(target))).rejects.toThrow();
    await db.exec("ROLLBACK");
    expect(
      (
        await db.query(
          'SELECT "goalId" FROM "Commitment" WHERE id = \'active-task\'',
        )
      ).rows,
    ).toEqual([{ goalId: "active" }]);
    expect((await db.query('SELECT id FROM "Goal"')).rows).toHaveLength(3);
    expect(
      (await db.query('SELECT id FROM "GoalMilestone"')).rows,
    ).toHaveLength(2);
    expect(await snapshot()).toEqual(before);
    await db.exec("DROP VIEW goal_dependency");

    await db.exec(sql(target));
    expect(await snapshot()).toEqual(before);
    expect(
      (
        await db.query(`SELECT to_regclass('"Goal"') AS goal,
        to_regclass('"GoalMilestone"') AS milestone,
        to_regtype('"GoalStatus"') AS status`)
      ).rows,
    ).toEqual([{ goal: null, milestone: null, status: null }]);
    expect(
      (
        await db.query(`SELECT column_name FROM information_schema.columns
        WHERE table_name = 'Commitment' AND column_name = 'goalId'`)
      ).rows,
    ).toEqual([]);
    expect(
      (
        await db.query<{ source: string }>(
          "SELECT prosrc AS source FROM pg_proc WHERE proname = 'pb_realtime_change'",
        )
      ).rows[0].source,
    ).not.toContain("Goal");

    // Existing realtime triggers must still execute after the function changes.
    await db.exec(
      `UPDATE "Commitment" SET title = 'Still editable' WHERE id = 'active-task'`,
    );
    expect(
      (
        await db.query(
          "SELECT title FROM \"Commitment\" WHERE id = 'active-task'",
        )
      ).rows,
    ).toEqual([{ title: "Still editable" }]);
  } finally {
    await db.close();
  }
});
