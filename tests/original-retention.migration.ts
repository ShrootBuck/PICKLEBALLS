import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("existing and in-flight uploads stay opted out, including during rollback", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE "MediaUpload" (id text PRIMARY KEY, "originalKey" text);
      INSERT INTO "MediaUpload" VALUES ('existing','originals/existing/file'),('pending',NULL);`);
    await db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/20270102054910_expire_new_media_originals/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    // Older servers omit the new field even after the migration.
    await db.exec(`INSERT INTO "MediaUpload" (id) VALUES ('older-server');
      UPDATE "MediaUpload" SET "originalKey"='originals/pending/file' WHERE id='pending';`);
    expect(
      (await db.query('SELECT * FROM "MediaUpload" ORDER BY id')).rows,
    ).toEqual([
      {
        id: "existing",
        originalKey: "originals/existing/file",
        expireOriginal: false,
      },
      { id: "older-server", originalKey: null, expireOriginal: false },
      {
        id: "pending",
        originalKey: "originals/pending/file",
        expireOriginal: false,
      },
    ]);
  } finally {
    await db.close();
  }
});
