import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migrations = new URL("../prisma/migrations/", import.meta.url);
const target = "20261209060000_remove_time_tracking";
const cleanup = readFileSync(
  new URL(`${target}/migration.sql`, migrations),
  "utf8",
);

test("retired tracking cleanup is atomic and preserves all unrelated records", async () => {
  const db = new PGlite();
  try {
    for (const name of readdirSync(migrations)
      .filter((name) => /^\d/.test(name) && name < target)
      .sort())
      await db.exec(
        readFileSync(new URL(`${name}/migration.sql`, migrations), "utf8"),
      );
    await db.exec(`
      INSERT INTO "User" (id, email, name, "updatedAt", "timeblockRoutine") VALUES
        ('owner', 'owner@example.invalid', 'Owner', now(), '{"classes":{}}'),
        ('peer', 'peer@example.invalid', 'Peer', now(), NULL);
      INSERT INTO "Circle" (id, slug, name, "updatedAt") VALUES ('circle', 'circle', 'Circle', now());
      INSERT INTO "Membership" ("userId", "circleId") VALUES ('owner', 'circle'), ('peer', 'circle');
      INSERT INTO "Commitment" (id, "userId", "circleId", day, title, "dueAt", "updatedAt") VALUES
        ('task', 'owner', 'circle', CURRENT_DATE, 'Keep task', now() + interval '1 day', now());
      INSERT INTO "Post" (id, kind, "circleId", "authorId", "requiredApprovals") VALUES
        ('proof', 'PROOF', 'circle', 'owner', 1);
      INSERT INTO "TaskProof" (id, "commitmentId", "ownerId", "circleId", "isLate") VALUES
        ('proof', 'task', 'owner', 'circle', false);
      INSERT INTO "TaskProofReview" (id, "proofId", "reviewerId", "circleId", decision, note) VALUES
        ('review', 'proof', 'peer', 'circle', 'APPROVED', 'Keep review');
      INSERT INTO "SocialReply" (id, "authorId", "circleId", "proofId", body, "updatedAt") VALUES
        ('reply', 'peer', 'circle', 'proof', 'Keep discussion', now());
      INSERT INTO "PendingProof" (id, "ownerId", "circleId", "commitmentId", "mediaIds") VALUES
        ('pending', 'owner', 'circle', 'task', ARRAY['video']);
      INSERT INTO "WorkSession" (id, "userId", "circleId", "commitmentId", "runningUserId", "endedAt", "updatedAt") VALUES
        ('running', 'owner', 'circle', 'task', 'owner', NULL, now()),
        ('stopped', 'owner', 'circle', 'task', NULL, now() + interval '1 second', now());
      INSERT INTO "TimeblockChat" (id, "userId", "updatedAt") VALUES ('chat', 'owner', now());
      INSERT INTO "TimeblockChatAttachment" (id, "chatId", filename, "mediaType", "sizeBytes", "objectKey") VALUES
        ('file', 'chat', 'private.txt', 'text/plain', 1, 'legacy-private/chat/file');
      INSERT INTO "ObjectDeletion" (key, "retryUntil") VALUES ('unrelated-file', now() + interval '1 day');
    `);
    // New submissions omit timing fields. Defaults keep old workers able to
    // finish their uploads while the preparation release rolls out.
    expect(
      (
        await db.query(
          'SELECT "startedAt" < "completedAt" AS valid FROM "PendingProof"',
        )
      ).rows,
    ).toEqual([{ valid: true }]);

    const snapshot = async () => {
      const { rows } = await db.query<{
        tablename: string;
      }>(`SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename NOT IN ('WorkSession', 'TimeblockChat', 'TimeblockChatAttachment', 'ObjectDeletion') ORDER BY tablename`);
      const result: Record<string, unknown> = {};
      for (const { tablename } of rows) {
        const omit =
          tablename === "User"
            ? " - 'timeblockRoutine'"
            : ["TaskProof", "PendingProof"].includes(tablename)
              ? " - 'startedAt' - 'completedAt'"
              : "";
        result[tablename] = (
          await db.query(
            `SELECT to_jsonb(t)${omit} AS data FROM "${tablename}" t ORDER BY (to_jsonb(t)${omit})::text`,
          )
        ).rows;
      }
      return result;
    };
    await db.exec("BEGIN; DELETE FROM \"User\" WHERE id = 'owner';");
    expect(
      (
        await db.query(
          "SELECT key FROM \"ObjectDeletion\" WHERE key != 'unrelated-file' ORDER BY key",
        )
      ).rows,
    ).toEqual([
      { key: "legacy-private/chat/file" },
      { key: "timeblock-chat/chat/" },
    ]);
    await db.exec("ROLLBACK");
    const before = await snapshot();
    const deletions = (await db.query('SELECT * FROM "ObjectDeletion"')).rows;
    await db.exec(
      'CREATE VIEW keep_timer_dependency AS SELECT id FROM "WorkSession"',
    );
    await expect(db.exec(cleanup)).rejects.toThrow();
    await db.exec("ROLLBACK");
    expect(await snapshot()).toEqual(before);
    expect((await db.query('SELECT * FROM "ObjectDeletion"')).rows).toEqual(
      deletions,
    );
    expect(
      (await db.query('SELECT id FROM "TimeblockChatAttachment"')).rows,
    ).toEqual([{ id: "file" }]);
    await db.exec("DROP VIEW keep_timer_dependency");

    await db.exec(cleanup);
    expect(await snapshot()).toEqual(before);
    expect(
      (await db.query(`SELECT key, prefix FROM "ObjectDeletion" ORDER BY key`))
        .rows,
    ).toEqual([
      { key: "legacy-private/chat/file", prefix: false },
      { key: "timeblock-chat/", prefix: true },
      { key: "unrelated-file", prefix: false },
    ]);
    expect(
      (
        await db.query(`SELECT table_name FROM information_schema.tables
      WHERE table_name IN ('WorkSession', 'TimeblockChat', 'TimeblockChatAttachment')`)
      ).rows,
    ).toEqual([]);
    expect(
      (
        await db.query(`SELECT column_name FROM information_schema.columns WHERE
      (table_name = 'User' AND column_name = 'timeblockRoutine') OR
      (table_name IN ('TaskProof', 'PendingProof') AND column_name IN ('startedAt', 'completedAt'))`)
      ).rows,
    ).toEqual([]);
    const source = (
      await db.query<{ prosrc: string }>(
        "SELECT prosrc FROM pg_proc WHERE proname = 'pb_realtime_change'",
      )
    ).rows[0].prosrc;
    expect(source).not.toMatch(/timeblock|WorkSession/i);
    await db.exec(`UPDATE "User" SET name = 'Still editable' WHERE id = 'owner';
      UPDATE "Commitment" SET title = 'Still editable' WHERE id = 'task';
      INSERT INTO "Post" (id, kind, "circleId", "authorId", "requiredApprovals") VALUES ('new-proof', 'PROOF', 'circle', 'owner', 1);
      INSERT INTO "TaskProof" (id, "commitmentId", "isLate") VALUES ('new-proof', 'task', false);`);
    expect((await db.query('SELECT id FROM "TaskProof"')).rows).toHaveLength(2);
  } finally {
    await db.close();
  }
}, 30000);
