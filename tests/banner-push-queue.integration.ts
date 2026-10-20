import { afterAll, expect, mock, spyOn, test } from "bun:test";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Run bun run test:integration against disposable Postgres.");
process.env.BACKGROUND_BACKEND = "postgres";
mock.module("server-only", () => ({}));
const push = mock(async () => ({ sent: 1, removed: 0 }));
mock.module("@/lib/push", () => ({ sendPushToUser: push }));
const { getPrisma } = await import("@/lib/prisma");
const { createQueueClient, getQueue } = await import("@/lib/queue");
const { deliverBannerPush, dispatchBannerPushes, recoverBannerPushes } =
  await import("@/lib/banner-push");
const prisma = getPrisma();
const boss = await createQueueClient(true);
const userId = "banner-queue-user";
const bannerId = "banner-queue-banner";
afterAll(async () => {
  await (await getQueue()).stop();
  await boss.stop();
  await prisma.banner.deleteMany({ where: { id: bannerId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

test("banner alerts recover from queue outages and failed jobs without losing or duplicating delivery", async () => {
  await prisma.user.create({
    data: { id: userId, name: "User", email: `${userId}@example.invalid` },
  });
  const banner = await prisma.banner.create({
    data: {
      id: bannerId,
      message: "Announcement",
      color: "#000000",
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 3600_000),
      pushDeliveries: { create: { recipientId: userId } },
    },
  });
  const producer = await getQueue();
  const failure = spyOn(producer, "send").mockRejectedValueOnce(
    new Error("Queue unavailable"),
  );
  try {
    await dispatchBannerPushes(banner.id);
    expect(
      await prisma.bannerPushDelivery.count({ where: { completedAt: null } }),
    ).toBe(1);
  } finally {
    failure.mockRestore();
  }
  await recoverBannerPushes();
  const [failed] = await boss.fetch<{ deliveryId: string }>(
    "banner-notification",
  );
  expect(failed).toBeDefined();
  await boss.fail(
    "banner-notification",
    failed.id,
    new Error("Worker stopped"),
  );
  const clock = spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
  try {
    await recoverBannerPushes();
  } finally {
    clock.mockRestore();
  }
  const [recovered] = await boss.fetch<{ deliveryId: string }>(
    "banner-notification",
  );
  expect(recovered).toBeDefined();
  expect(recovered.id).not.toBe(failed.id);
  expect(recovered.data.deliveryId).toBe(failed.data.deliveryId);
  await deliverBannerPush(recovered.data.deliveryId);
  await boss.complete("banner-notification", recovered.id);
  await deliverBannerPush(recovered.data.deliveryId);
  expect(push).toHaveBeenCalledTimes(1);
  expect(
    (
      await prisma.bannerPushDelivery.findUniqueOrThrow({
        where: { id: recovered.data.deliveryId },
      })
    ).completedAt,
  ).not.toBeNull();
}, 20_000);
