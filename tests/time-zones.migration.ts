import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const sql = readFileSync(
  new URL(
    "../prisma/migrations/20261022233030_circle_time_zones/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
test("timezone expansion preserves populated records and remains readable by old code", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE "Circle" (id text PRIMARY KEY, name text);
      CREATE TABLE "Streak" (id text PRIMARY KEY, "startedAt" timestamp, "retiredAt" timestamp);
      CREATE TABLE "StreakEntry" (id text PRIMARY KEY, day date, "occurredAt" timestamp);
      CREATE TABLE "Commitment" (id text PRIMARY KEY, day date, "dueAt" timestamp);
      CREATE TABLE "BucketItem" (id text PRIMARY KEY, "scheduledFor" timestamp);
      INSERT INTO "Circle" VALUES ('a','After school'), ('b','Friends');
      INSERT INTO "Streak" VALUES ('active','2026-10-22 06:30',NULL), ('retired','2026-10-01 02:00','2026-10-20 06:00');
      INSERT INTO "StreakEntry" VALUES ('entry','2026-10-21','2026-10-22 06:45');
      INSERT INTO "Commitment" VALUES ('task','2026-10-21','2026-10-23 06:30');
      INSERT INTO "BucketItem" VALUES ('plan','2026-10-24 06:30');
    `);
    const before = await db.query(
      'SELECT * FROM "StreakEntry", "Commitment", "BucketItem"',
    );
    await db.exec(sql);
    expect(
      (
        await db.query(
          'SELECT * FROM "StreakEntry", "Commitment", "BucketItem"',
        )
      ).rows,
    ).toEqual(before.rows);
    expect((await db.query('SELECT "timeZone" FROM "Circle"')).rows).toEqual([
      { timeZone: "America/Phoenix" },
      { timeZone: "America/Phoenix" },
    ]);
    expect(
      (
        await db.query(
          'SELECT "startedDay"::text, "retiredTimeZone" FROM "Streak" ORDER BY id',
        )
      ).rows,
    ).toEqual([
      { startedDay: "2026-10-21", retiredTimeZone: null },
      { startedDay: "2026-09-30", retiredTimeZone: "America/Phoenix" },
    ]);
    // An application rollback retains columns and data. Old inserts still work.
    await db.exec(
      `INSERT INTO "Circle" (id,name) VALUES ('old','Old writer'); INSERT INTO "Streak" (id,"startedAt") VALUES ('old','2026-10-22 06:30');`,
    );
    expect(
      (
        await db.query<{ timeZone: string }>(
          `SELECT "timeZone" FROM "Circle" WHERE id='old'`,
        )
      ).rows[0].timeZone,
    ).toBe("America/Phoenix");
    expect((await db.query('SELECT id, name FROM "Circle"')).rows).toHaveLength(
      3,
    );
  } finally {
    await db.close();
  }
});
