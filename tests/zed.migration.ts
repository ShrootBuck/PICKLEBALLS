import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const directory = new URL("../prisma/migrations/", import.meta.url);
const target = "20261103220437_zed_group_chat";
const sql = (name: string) =>
  readFileSync(new URL(`${name}/migration.sql`, directory), "utf8");

test("Zed migration and its transaction rollback preserve populated chat, users, sessions and reactions", async () => {
  const db = new PGlite();
  try {
    for (const name of readdirSync(directory)
      .filter((n) => /^\d/.test(n) && n < target)
      .sort())
      await db.exec(sql(name));
    await db.exec(`
      INSERT INTO "User" (id,email,name,"updatedAt") VALUES ('a','a@test.invalid','A',now()),('b','b@test.invalid','B',now());
      INSERT INTO "Session" (id,token,"userId","expiresAt","updatedAt") VALUES ('session','keep-session','a',now()+interval '1 day',now());
      INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ('circle','circle','Circle',now());
      INSERT INTO "Membership" ("userId","circleId") VALUES ('a','circle'),('b','circle');
      INSERT INTO "DirectConversation" (id,"circleId",sequence,revision) VALUES ('group','circle',1,1);
      INSERT INTO "DirectConversation" (id,"userAId","userBId",sequence,revision) VALUES ('private','a','b',1,1);
      INSERT INTO "DirectMessage" (id,"conversationId","senderId","clientId",sequence,revision,body) VALUES ('group-message','group','a','group-client',1,1,'Keep group history'),('private-message','private','a','private-client',1,1,'Keep private history');
      INSERT INTO "DirectReaction" ("messageId","userId",emoji) VALUES ('group-message','b','🔥');
      INSERT INTO "MessagePushDelivery" (id,"messageId","recipientId") VALUES ('push','group-message','b');
    `);
    const tables = [
      "User",
      "Session",
      "Membership",
      "DirectConversation",
      "DirectMessage",
      "DirectReaction",
      "MessagePushDelivery",
    ];
    const snapshot = async () =>
      Promise.all(
        tables.map(
          async (table) => (await db.query(`SELECT * FROM "${table}"`)).rows,
        ),
      );
    const before = await snapshot();
    await db.exec(sql(target).replace(/COMMIT;\s*$/, "ROLLBACK;"));
    expect(await snapshot()).toEqual(before);
    await db.exec(sql(target));
    expect(await snapshot()).toEqual(before);
    // An old writer still works without supplying any Zed fields.
    await db.exec(
      `INSERT INTO "DirectMessage" (id,"conversationId","senderId","clientId",sequence,revision,body) VALUES ('new','group','b','new-client',2,2,'@Zed hello')`,
    );
    await db.exec(`INSERT INTO "ZedReply" ("messageId") VALUES ('new')`);
    await expect(
      db.exec(`INSERT INTO "ZedReply" ("messageId") VALUES ('new')`),
    ).rejects.toThrow();
    // Deleting one request removes its outbox, never unrelated history.
    await db.exec(`DELETE FROM "DirectMessage" WHERE id='new'`);
    expect((await db.query('SELECT * FROM "ZedReply"')).rows).toHaveLength(0);
    expect(await snapshot()).toEqual(before);
  } finally {
    await db.close();
  }
}, 30_000);
