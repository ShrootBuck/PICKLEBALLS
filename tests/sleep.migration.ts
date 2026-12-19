import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { directory, sql } from "./legacy-posts-seed";

const target = "20261219231904_sleep_duration";
test("sleep migration and rollback preserve active members and sessions", async () => {
  const db = new PGlite();
  try {
    for (const name of readdirSync(directory)
      .filter((name) => /^\d/.test(name) && name < target)
      .sort())
      await db.exec(sql(name));
    await db.exec(`
      INSERT INTO "User" (id,email,name,"updatedAt") VALUES ('u','u@test.invalid','U',now());
      INSERT INTO "Session" (id,token,"userId","expiresAt","updatedAt") VALUES ('s','token','u',now()+interval '1 day',now());
      INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ('c','circle','Circle',now());
      INSERT INTO "Membership" ("userId","circleId") VALUES ('u','c');
    `);
    const snapshot = async () =>
      (
        await db.query(
          'SELECT * FROM "Membership" JOIN "Session" USING ("userId")',
        )
      ).rows;
    const before = await snapshot();
    await db.exec(`BEGIN; ${sql(target)} ROLLBACK;`);
    expect(await snapshot()).toEqual(before);
    await db.exec(sql(target));
    expect(await snapshot()).toEqual(before);
    await db.exec(
      `INSERT INTO "SleepEntry" ("userId","circleId","wakeDate",minutes) VALUES ('u','c',CURRENT_DATE,444)`,
    );
    await expect(
      db.exec(`UPDATE "SleepEntry" SET minutes=1441`),
    ).rejects.toThrow();
    await db.exec(`UPDATE "Session" SET "updatedAt"=now() WHERE id='s'`);
    expect((await db.query('SELECT minutes FROM "SleepEntry"')).rows).toEqual([
      { minutes: 444 },
    ]);
  } finally {
    await db.close();
  }
}, 30000);
