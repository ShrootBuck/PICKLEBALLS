import { afterAll, expect, mock, spyOn, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error(
    "Run with bun run test:integration against disposable Postgres.",
  );
process.env.BACKGROUND_BACKEND = "postgres";
mock.module("server-only", () => ({}));
const push = mock(async () => ({ sent: 1, removed: 0 }));
mock.module("@/lib/push", () => ({ sendPushToUser: push }));
const { getPrisma } = await import("@/lib/prisma");
const { createQueueClient, getQueue } = await import("@/lib/queue");
const { createSupportThread, replyToSupport } = await import("@/lib/support");
const { deliverSupportPush, dispatchSupportPushes, recoverSupportPushes } =
  await import("@/lib/support-push");
const prisma = getPrisma();
const boss = await createQueueClient(true);
afterAll(async () => {
  await (await getQueue()).stop();
  await boss.stop();
  await prisma.user.deleteMany({
    where: { id: { startsWith: "support-queue-" } },
  });
  await prisma.$disconnect();
});

test("support replies survive a failed queue job and recovery delivers the saved notification", async () => {
  const user = { userId: "support-queue-user", admin: false };
  const admin = { userId: "support-queue-admin", admin: true };
  await prisma.user.createMany({
    data: [user, admin].map(({ userId }) => ({
      id: userId,
      name: userId,
      email: `${userId}@example.invalid`,
    })),
  });
  const thread = await createSupportThread(user, {
    clientId: randomUUID(),
    category: "FEEDBACK",
    subject: "Feedback notification recovery",
    body: "Could we try this?",
  });
  const send = async () => {
    const message = await replyToSupport(admin, thread.id, {
      clientId: randomUUID(),
      body: "Thanks for the feedback!",
    });
    await dispatchSupportPushes();
    return message;
  };
  const fetch = async () => {
    const [job] = await boss.fetch<{ deliveryId: string }>(
      "support-notification",
    );
    expect(job).toBeDefined();
    return job;
  };
  await send();
  const first = await fetch();
  await deliverSupportPush(first.data.deliveryId);
  await boss.complete("support-notification", first.id);
  expect(push).toHaveBeenCalledTimes(1);

  const message = await send();
  const failed = await fetch();
  await boss.fail(
    "support-notification",
    failed.id,
    new Error("Worker stopped"),
  );
  expect(
    (
      await prisma.supportPushDelivery.findUniqueOrThrow({
        where: { id: failed.data.deliveryId },
      })
    ).attempts,
  ).toBe(0);
  const clock = spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
  try {
    await recoverSupportPushes();
  } finally {
    clock.mockRestore();
  }
  const recovered = await fetch();
  expect(recovered.id).not.toBe(failed.id);
  expect(recovered.data.deliveryId).toBe(failed.data.deliveryId);
  await deliverSupportPush(recovered.data.deliveryId);
  await boss.complete("support-notification", recovered.id);
  expect(push).toHaveBeenCalledTimes(2);
  expect(
    (
      await prisma.supportPushDelivery.findUniqueOrThrow({
        where: {
          messageId_recipientId: {
            messageId: message.id,
            recipientId: user.userId,
          },
        },
      })
    ).completedAt,
  ).not.toBeNull();
}, 20_000);
