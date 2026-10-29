import { expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use the disposable integration runner.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { reserveMessageUpload } = await import("@/lib/upload-budget");
const { serializable } = await import("@/lib/transaction");
const prisma = getPrisma();
test("concurrent reservations cannot exceed 50 GB and failures roll back both counters", async () => {
  const user = randomUUID();
  const key = `app:message-upload-mb:${user}`;
  await prisma.rateLimit.create({
    data: {
      id: randomUUID(),
      key,
      count: 49 * 1024,
      lastRequest: BigInt(Date.now()),
    },
  });
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      serializable((tx) => reserveMessageUpload(tx, user, 1024 ** 3)),
    ),
  );
  expect(
    results.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  expect(await prisma.rateLimit.findUnique({ where: { key } })).toMatchObject({
    count: 50 * 1024,
  });
  expect(
    await prisma.rateLimit.findUnique({
      where: { key: `app:message-upload-count:${user}` },
    }),
  ).toMatchObject({ count: 1 });
});
test("hourly allowance blocks the 101st ticket and resets without clearing the daily allowance", async () => {
  const user = randomUUID();
  const key = `app:message-upload-count:${user}`;
  await prisma.rateLimit.create({
    data: {
      id: randomUUID(),
      key,
      count: 100,
      lastRequest: BigInt(Date.now()),
    },
  });
  await expect(
    serializable((tx) => reserveMessageUpload(tx, user, 1)),
  ).rejects.toThrow("100 uploads");
  expect(
    await prisma.rateLimit.findUnique({
      where: { key: `app:message-upload-mb:${user}` },
    }),
  ).toBeNull();
  await prisma.rateLimit.update({
    where: { key },
    data: { lastRequest: BigInt(Date.now() - 3600_001) },
  });
  await serializable((tx) => reserveMessageUpload(tx, user, 1024 ** 3));
  expect(await prisma.rateLimit.findUnique({ where: { key } })).toMatchObject({
    count: 1,
  });
  expect(
    await prisma.rateLimit.findUnique({
      where: { key: `app:message-upload-mb:${user}` },
    }),
  ).toMatchObject({ count: 1024 });
});

test("expired unclaimed message files are removed while sent and recent files survive", async () => {
  mock.module("@/lib/r2", () => ({
    r2: () => ({ bucket: "test", client: { send: async () => ({}) } }),
  }));
  const { drainObjectDeletions } = await import("@/lib/deletion-storage");
  const user = `file-cleanup-${randomUUID()}`;
  await prisma.user.create({
    data: {
      id: user,
      name: "Cleanup fixture",
      email: `${user}@example.invalid`,
    },
  });
  const chat = await prisma.directConversation.create({
    data: { userAId: user, userBId: user },
  });
  const files = await Promise.all(
    ["expired", "claimed", "recent"].map((kind) =>
      prisma.mediaUpload.create({
        data: {
          id: `f_${randomUUID()}`,
          ownerId: user,
          directConversationId: chat.id,
          fileName: `${kind}.zip`,
          mimeType: "application/octet-stream",
          sizeBytes: 100,
          objectKey: `staging/${randomUUID()}`,
          uploadId: kind === "claimed" ? null : randomUUID(),
          ready: kind === "claimed",
          claimed: kind === "claimed",
          createdAt: new Date(
            Date.now() - (kind === "recent" ? 1000 : 86400_001),
          ),
        },
      }),
    ),
  );
  await drainObjectDeletions();
  expect(
    await prisma.mediaUpload.findUnique({ where: { id: files[0].id } }),
  ).toBeNull();
  expect(
    await prisma.mediaUpload.count({
      where: { id: { in: [files[1].id, files[2].id] } },
    }),
  ).toBe(2);
  expect(
    await prisma.objectDeletion.findUnique({
      where: { key: files[0].objectKey },
    }),
  ).not.toBeNull();
});
