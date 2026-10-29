import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("filename expansion preserves existing attachments, messages, and old writers", async () => {
  const db = new PGlite();
  const directory = new URL("../prisma/migrations/", import.meta.url);
  const target = "20261029013953_message_files";
  try {
    for (const name of readdirSync(directory)
      .filter((name) => /^\d/.test(name) && name < target)
      .sort())
      await db.exec(
        readFileSync(new URL(`${name}/migration.sql`, directory), "utf8"),
      );
    await db.exec(`INSERT INTO "User" (id,email,name,"updatedAt") VALUES ('owner','file@test.invalid','Owner',now());
      INSERT INTO "DirectConversation" (id,"userAId","userBId") VALUES ('chat','owner','owner');
      INSERT INTO "MediaUpload" (id,"ownerId","directConversationId","mimeType","sizeBytes","objectKey",ready,claimed) VALUES ('i_old','owner','chat','image/png',123,'keep-original',true,true);
      INSERT INTO "DirectMessage" (id,"conversationId","senderId","clientId",sequence,revision,body,"mediaIds") VALUES ('message','chat','owner','client',1,1,'Keep this',ARRAY['i_old']);`);
    const original = (
      await db.query<Record<string, unknown>>('SELECT * FROM "MediaUpload"')
    ).rows;
    const messages = (await db.query('SELECT * FROM "DirectMessage"')).rows;
    const sql = readFileSync(
      new URL(`${target}/migration.sql`, directory),
      "utf8",
    );
    await db.exec(`BEGIN; ${sql} ROLLBACK;`);
    expect(
      (await db.query<Record<string, unknown>>('SELECT * FROM "MediaUpload"'))
        .rows,
    ).toEqual(original);
    await db.exec(sql);
    expect(
      (await db.query<Record<string, unknown>>('SELECT * FROM "MediaUpload"'))
        .rows,
    ).toEqual(original.map((row) => ({ ...row, fileName: null })));
    expect((await db.query('SELECT * FROM "DirectMessage"')).rows).toEqual(
      messages,
    );
    await db.exec(
      `INSERT INTO "MediaUpload" (id,"ownerId","directConversationId","mimeType","sizeBytes","objectKey") VALUES ('old-writer','owner','chat','image/png',456,'old-client');`,
    );
    expect(
      (
        await db.query(
          'SELECT "fileName" FROM "MediaUpload" WHERE id=\'old-writer\'',
        )
      ).rows,
    ).toEqual([{ fileName: null }]);
  } finally {
    await db.close();
  }
}, 30000);
