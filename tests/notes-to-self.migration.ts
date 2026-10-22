import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = (name: string) =>
  readFileSync(
    new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url),
    "utf8",
  );

test("self-chat expansion preserves populated chats and remains writable by old clients", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE "User" (id text PRIMARY KEY);
      CREATE TABLE "Circle" (id text PRIMARY KEY);
      CREATE TABLE "Membership" ("userId" text, "circleId" text);
      CREATE TABLE "MediaUpload" (id text PRIMARY KEY, "circleId" text NOT NULL);
      INSERT INTO "User" VALUES ('a'),('b');
      INSERT INTO "Circle" VALUES ('circle');
    `);
    await db.exec(migration("20261015031746_direct_messages"));
    await db.exec(migration("20261015044853_circle_group_chat"));
    await db.exec(`
      INSERT INTO "DirectConversation" (id,"userAId","userBId") VALUES ('pair','a','b');
      INSERT INTO "DirectConversation" (id,"circleId") VALUES ('group','circle');
      INSERT INTO "DirectMessage" (id,"conversationId","senderId","recipientId","clientId",sequence,revision,body,"mediaIds","readAt")
        VALUES ('message','pair','a','b','retry',1,1,'Keep me',ARRAY['photo'],'2026-10-21');
      INSERT INTO "DirectReaction" VALUES ('message','b','🔥');
      INSERT INTO "MediaUpload" VALUES ('photo',NULL,'pair');
    `);
    const tables = [
      "DirectConversation",
      "DirectMessage",
      "DirectReaction",
      "MediaUpload",
    ];
    const before = await Promise.all(
      tables.map((table) => db.query(`SELECT * FROM "${table}"`)),
    );
    await db.exec(migration("20261022210000_notes_to_self"));
    for (const [index, table] of tables.entries())
      expect((await db.query(`SELECT * FROM "${table}"`)).rows).toEqual(
        before[index].rows,
      );
    await db.exec(`
      INSERT INTO "DirectConversation" (id,"userAId","userBId") VALUES ('self','a','a');
      INSERT INTO "DirectMessage" (id,"conversationId","senderId","recipientId","clientId",sequence,revision,body)
        VALUES ('legacy-note','self','a','a','old-writer',1,1,'Keep this too');
    `);
    for (const values of [
      "('duplicate','a','a')",
      "('reversed','b','a')",
      "('missing','a',NULL)",
    ]) {
      await expect(
        db.exec(
          `INSERT INTO "DirectConversation" (id,"userAId","userBId") VALUES ${values}`,
        ),
      ).rejects.toThrow();
    }
    await expect(
      db.exec(
        `INSERT INTO "DirectConversation" (id,"circleId","userAId","userBId") VALUES ('mixed','circle','a','a')`,
      ),
    ).rejects.toThrow();
    // Application rollback retains the expanded constraints and all new notes.
    await db.exec(
      `UPDATE "DirectMessage" SET "readAt" = now() WHERE "recipientId" = 'a';`,
    );
    expect(
      (
        await db.query(
          `SELECT body FROM "DirectMessage" WHERE id = 'legacy-note'`,
        )
      ).rows,
    ).toEqual([{ body: "Keep this too" }]);
  } finally {
    await db.close();
  }
});
