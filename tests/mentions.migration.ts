import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("mention expansion preserves existing notifications and supports old writers after rollback", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `CREATE TYPE "ActivityKind" AS ENUM ('REPLY_POSTED', 'PROOF_SUBMITTED'); CREATE TABLE notices (id text PRIMARY KEY, kind "ActivityKind", body text); INSERT INTO notices VALUES ('old', 'REPLY_POSTED', 'Keep this reply');`,
    );
    const before = (await db.query("SELECT * FROM notices")).rows;
    await db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/20261029223456_mentions/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect((await db.query("SELECT * FROM notices")).rows).toEqual(before);
    await db.exec(
      `INSERT INTO notices VALUES ('mention', 'MENTIONED', '@Eddie'), ('rollback-writer', 'PROOF_SUBMITTED', 'Original client');`,
    );
    expect(
      (await db.query("SELECT * FROM notices ORDER BY id")).rows,
    ).toHaveLength(3);
    expect(
      (await db.query("SELECT * FROM notices WHERE id = 'old'")).rows,
    ).toEqual(before);
  } finally {
    await db.close();
  }
});
