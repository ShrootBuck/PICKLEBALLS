import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("review media expansion preserves verdicts and supports older writers and application rollback", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE "TaskProofReview" (id text PRIMARY KEY, decision text, note text);
      INSERT INTO "TaskProofReview" VALUES ('approval','APPROVED','Keep this'),('challenge','CHALLENGED','Missing page');`);
    const before = (
      await db.query('SELECT * FROM "TaskProofReview" ORDER BY id')
    ).rows;
    await db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/20261022230102_proof_review_media/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(
      (
        await db.query(
          'SELECT id, decision, note FROM "TaskProofReview" ORDER BY id',
        )
      ).rows,
    ).toEqual(before);
    expect(
      (await db.query('SELECT "mediaIds" FROM "TaskProofReview"')).rows,
    ).toEqual([{ mediaIds: [] }, { mediaIds: [] }]);
    await db.exec(`INSERT INTO "TaskProofReview" (id,decision,note) VALUES ('old-client','APPROVED','Still works');
      UPDATE "TaskProofReview" SET "mediaIds" = ARRAY['photo','video'] WHERE id='approval';
      UPDATE "TaskProofReview" SET note='Old code can still write' WHERE id='approval';`);
    expect(
      (
        await db.query(
          'SELECT "mediaIds" FROM "TaskProofReview" WHERE id=\'approval\'',
        )
      ).rows,
    ).toEqual([{ mediaIds: ["photo", "video"] }]);
    expect(
      (
        await db.query(
          'SELECT "mediaIds" FROM "TaskProofReview" WHERE id=\'old-client\'',
        )
      ).rows,
    ).toEqual([{ mediaIds: [] }]);
  } finally {
    await db.close();
  }
});
