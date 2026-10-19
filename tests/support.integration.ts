import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error(
    "Run with bun run test:integration against disposable Postgres.",
  );
mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const id = headers.get("x-test-user");
        return id ? { user: { id } } : null;
      },
    },
  },
}));
const push = mock(async () => ({ sent: 1, removed: 0 }));
mock.module("@/lib/push", () => ({ sendPushToUser: push }));
const { getPrisma } = await import("@/lib/prisma");
const {
  createSupportThread,
  replyToSupport,
  supportThread,
  supportList,
  supportCounts,
  changeSupportThread,
} = await import("@/lib/support");
const { authorizedSupportScreenshot } = await import("@/lib/support-files");
const { supportActor } = await import("@/lib/support-request");
const { deliverSupportPush } = await import("@/lib/support-push");
const { deleteOwnAccount } = await import("@/lib/deletions");
const { SUPER_ADMIN_DISCORD_ID } = await import("@/lib/super-admin");
const prisma = getPrisma();
const user = { userId: "support-user", admin: false };
const stranger = { userId: "support-stranger", admin: false };
const admin = { userId: "support-admin", admin: true };
const draft = (subject = "Timer stopped", category = "BUG") => ({
  clientId: randomUUID(),
  subject,
  category,
  body: "I was timing a task and it stopped.",
});
const reply = (body = "Thanks for reporting this.") => ({
  clientId: randomUUID(),
  body,
});
async function upload(ownerId: string) {
  return prisma.supportAttachment.create({
    data: {
      ownerId,
      name: "screen.webp",
      objectKey: `support-test/${randomUUID()}`,
      ready: true,
    },
  });
}
beforeAll(async () => {
  await prisma.user.createMany({
    data: [user, stranger, admin].map((actor) => ({
      id: actor.userId,
      name: actor.userId,
      email: `${actor.userId}@example.invalid`,
      ...(actor.admin ? { discordId: SUPER_ADMIN_DISCORD_ID } : {}),
    })),
  });
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { startsWith: "support-" } } });
  await prisma.$disconnect();
});

test("circless users can submit; duplicate requests and concurrent retries create one conversation", async () => {
  const input = draft();
  const results = await Promise.all([
    createSupportThread(user, input),
    createSupportThread(user, input),
    createSupportThread(user, input),
  ]);
  expect(new Set(results.map((row) => row.id)).size).toBe(1);
  expect(
    await prisma.supportMessage.count({ where: { threadId: results[0].id } }),
  ).toBe(1);
  expect(
    await prisma.supportPushDelivery.count({
      where: {
        message: { threadId: results[0].id },
        recipientId: admin.userId,
      },
    }),
  ).toBe(1);
  expect(
    (await supportList(user, { filter: "all" })).items.some(
      (item) => item.id === results[0].id,
    ),
  ).toBe(true);
});

test("only the sender and team can read or mutate a thread; admin routes check the real session", async () => {
  const thread = await createSupportThread(user, draft());
  await expect(supportThread(stranger, thread.id)).rejects.toMatchObject({
    status: 404,
  });
  await expect(
    replyToSupport(stranger, thread.id, reply()),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    changeSupportThread(stranger, thread.id, {
      action: "status",
      status: "RESOLVED",
      clientId: randomUUID(),
    }),
  ).rejects.toMatchObject({ status: 404 });
  expect((await supportList(stranger, { filter: "all" })).items).toHaveLength(
    0,
  );
  await expect(
    replyToSupport(user, thread.id, { ...reply(), internal: true }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    changeSupportThread(user, thread.id, {
      action: "priority",
      priority: true,
    }),
  ).rejects.toMatchObject({ status: 403 });
  const request = (id?: string, origin = "http://localhost:3317") =>
    new Request("http://localhost:3317/api/superadmin/support", {
      method: "POST",
      headers: { ...(id ? { "x-test-user": id } : {}), origin },
    });
  await expect(supportActor(request(), true)).rejects.toMatchObject({
    status: 401,
  });
  await expect(supportActor(request(user.userId), true)).rejects.toMatchObject({
    status: 404,
  });
  await expect(
    supportActor(request(admin.userId, "https://evil.example"), true),
  ).rejects.toMatchObject({ status: 403 });
  expect((await supportActor(request(admin.userId), true)).admin).toBe(true);
});

test("internal notes never appear in user history, previews, searches, unread state, or push deliveries", async () => {
  const thread = await createSupportThread(
    user,
    draft("Private note test", "FEEDBACK"),
  );
  const note = await replyToSupport(admin, thread.id, {
    ...reply("PRIVATE STAFF DETAIL 456"),
    internal: true,
  });
  expect(
    (await supportThread(admin, thread.id)).messages.some(
      (message) => message.id === note.id,
    ),
  ).toBe(true);
  const own = await supportThread(user, thread.id);
  expect(JSON.stringify(own)).not.toContain("PRIVATE STAFF DETAIL");
  expect(own.unread).toBe(false);
  expect(
    (await supportList(user, { filter: "all", q: "PRIVATE STAFF DETAIL" }))
      .items,
  ).toHaveLength(0);
  expect(
    await prisma.supportPushDelivery.count({ where: { messageId: note.id } }),
  ).toBe(0);
  expect((await supportThread(admin, thread.id)).needsReply).toBe(true);
});

test("replies are idempotent, stale reads do not clear new replies, and users can reopen resolved feedback", async () => {
  const thread = await createSupportThread(
    user,
    draft("A feature idea", "FEEDBACK"),
  );
  const old = await supportThread(user, thread.id);
  const input = { ...reply("Thank you!"), resolve: true };
  const replies = await Promise.all([
    replyToSupport(admin, thread.id, input),
    replyToSupport(admin, thread.id, input),
  ]);
  expect(replies[0].id).toBe(replies[1].id);
  let current = await supportThread(user, thread.id);
  expect(current.status).toBe("RESOLVED");
  expect(current.unread).toBe(true);
  await changeSupportThread(user, thread.id, {
    action: "read",
    through: old.sequence,
  });
  expect((await supportThread(user, thread.id)).unread).toBe(true);
  await changeSupportThread(user, thread.id, {
    action: "read",
    through: current.sequence,
  });
  expect((await supportThread(user, thread.id)).unread).toBe(false);
  await replyToSupport(user, thread.id, reply("One more thing…"));
  current = await supportThread(admin, thread.id);
  expect(current.status).toBe("OPEN");
  expect(current.needsReply).toBe(true);
  expect(current.unread).toBe(true);
  expect((await supportCounts(admin)).needsReply).toBeGreaterThan(0);
});

test("screenshots cannot be stolen, shared across threads, or read by another user", async () => {
  const file = await upload(user.userId);
  const other = await upload(stranger.userId);
  expect(
    await authorizedSupportScreenshot(stranger.userId, file.id),
  ).toBeNull();
  const count = await prisma.supportThread.count();
  await expect(
    createSupportThread(user, { ...draft(), attachmentIds: [other.id] }),
  ).rejects.toMatchObject({ status: 400 });
  expect(await prisma.supportThread.count()).toBe(count);
  const thread = await createSupportThread(user, {
    ...draft(),
    attachmentIds: [file.id],
  });
  expect((await authorizedSupportScreenshot(user.userId, file.id))?.id).toBe(
    file.id,
  );
  expect((await authorizedSupportScreenshot(admin.userId, file.id))?.id).toBe(
    file.id,
  );
  expect(
    await authorizedSupportScreenshot(stranger.userId, file.id),
  ).toBeNull();
  await expect(
    createSupportThread(user, { ...draft(), attachmentIds: [file.id] }),
  ).rejects.toMatchObject({ status: 400 });
  expect(
    (await supportThread(user, thread.id)).messages[0].attachments,
  ).toEqual([{ id: file.id, name: file.name }]);
});

test("push delivery respects preferences, unread state, current access, and retries without content on lock screens", async () => {
  const thread = await createSupportThread(user, draft());
  const message = await replyToSupport(
    admin,
    thread.id,
    reply("Secret details must stay in the app"),
  );
  const delivery = await prisma.supportPushDelivery.findFirstOrThrow({
    where: { messageId: message.id, recipientId: user.userId },
  });
  push.mockClear();
  await Promise.all([
    deliverSupportPush(delivery.id),
    deliverSupportPush(delivery.id),
  ]);
  expect(push).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(push.mock.calls)).not.toContain("Secret details");
  const later = await replyToSupport(admin, thread.id, reply("Another update"));
  const pending = await prisma.supportPushDelivery.findFirstOrThrow({
    where: { messageId: later.id },
  });
  await prisma.notificationPreference.upsert({
    where: { userId: user.userId },
    create: { userId: user.userId, supportReplies: false },
    update: { supportReplies: false },
  });
  await deliverSupportPush(pending.id);
  expect(push).toHaveBeenCalledTimes(1);
  await prisma.notificationPreference.update({
    where: { userId: user.userId },
    data: { supportReplies: true },
  });
  const latest = await replyToSupport(
    admin,
    thread.id,
    reply("Read before push"),
  );
  const latestDelivery = await prisma.supportPushDelivery.findFirstOrThrow({
    where: { messageId: latest.id },
  });
  const state = await supportThread(user, thread.id);
  await changeSupportThread(user, thread.id, {
    action: "read",
    through: state.sequence,
  });
  await deliverSupportPush(latestDelivery.id);
  expect(push).toHaveBeenCalledTimes(1);
});

test("history pagination keeps all messages available and account deletion removes private files", async () => {
  const actor = { userId: "support-deleting", admin: false };
  await prisma.user.create({
    data: {
      id: actor.userId,
      name: "Deleting user",
      email: "support-deleting@example.invalid",
    },
  });
  const file = await upload(actor.userId);
  const orphan = await upload(actor.userId);
  const thread = await createSupportThread(actor, {
    ...draft(),
    attachmentIds: [file.id],
  });
  const staffFile = await upload(admin.userId);
  await replyToSupport(admin, thread.id, {
    ...reply(),
    attachmentIds: [staffFile.id],
  });
  await prisma.supportMessage.createMany({
    data: Array.from({ length: 55 }, (_, index) => ({
      threadId: thread.id,
      authorId: actor.userId,
      clientId: randomUUID(),
      sequence: index + 3,
      body: `Message ${index}`,
    })),
  });
  await prisma.supportThread.update({
    where: { id: thread.id },
    data: { sequence: 57 },
  });
  const latest = await supportThread(actor, thread.id);
  expect(latest.messages).toHaveLength(50);
  expect(latest.hasEarlier).toBe(true);
  const earlier = await supportThread(
    actor,
    thread.id,
    latest.messages[0].sequence,
  );
  expect(earlier.messages).toHaveLength(7);
  expect(earlier.hasEarlier).toBe(false);
  const now = new Date();
  await prisma.session.create({
    data: {
      id: "support-delete-session",
      token: randomUUID(),
      userId: actor.userId,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 3600_000),
    },
  });
  await deleteOwnAccount(actor.userId, "support-delete-session", "DELETE", now);
  expect(
    await prisma.supportThread.findUnique({ where: { id: thread.id } }),
  ).toBeNull();
  for (const item of [file, orphan, staffFile])
    expect(
      await prisma.objectDeletion.findUnique({
        where: { key: item.objectKey },
      }),
    ).not.toBeNull();
  expect(
    await prisma.user.findUnique({ where: { id: user.userId } }),
  ).not.toBeNull();
});
