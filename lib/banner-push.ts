import "server-only";
import { getPrisma } from "@/lib/prisma";
import { sendPushToUser } from "@/lib/push";
import { enqueueJob, usesLocalWorker } from "@/lib/queue";

export async function deliverBannerPush(id: string) {
  const prisma = getPrisma();
  const now = new Date();
  const claim = await prisma.bannerPushDelivery.updateMany({
    where: { id, completedAt: null, nextAttemptAt: { lte: now } },
    data: {
      attempts: { increment: 1 },
      nextAttemptAt: new Date(now.getTime() + 2 * 60_000),
    },
  });
  if (!claim.count) return { skipped: true };
  try {
    const delivery = await prisma.bannerPushDelivery.findUnique({
      where: { id },
      include: { banner: true },
    });
    if (!delivery) return { skipped: true };
    const { banner, recipientId } = delivery;
    // Announce scheduled banners at creation too. Never send an expired notice.
    const eligible =
      banner.endsAt > now &&
      delivery.createdAt.getTime() > now.getTime() - 86400_000;
    if (eligible) {
      const message = banner.message.trim().replaceAll(/\s+/g, " ");
      await sendPushToUser(
        recipientId,
        {
          title: "New announcement",
          body: message.length > 180 ? `${message.slice(0, 179)}…` : message,
          url: "/",
          tag: `banner:${banner.id}`,
        },
        true,
      );
    }
    await prisma.bannerPushDelivery.updateMany({
      where: { id },
      data: { completedAt: new Date() },
    });
    return { sent: eligible };
  } catch (error) {
    const delivery = await prisma.bannerPushDelivery.findUnique({
      where: { id },
    });
    if (delivery)
      await prisma.bannerPushDelivery.updateMany({
        where: { id, completedAt: null },
        data: {
          nextAttemptAt: new Date(
            Date.now() +
              Math.min(
                3600_000,
                30_000 * 2 ** Math.min(delivery.attempts - 1, 7),
              ),
          ),
        },
      });
    throw error;
  }
}

export async function dispatchBannerPushes(bannerId?: string) {
  // Creation has already committed. A queue outage must not turn a saved
  // announcement into an apparent failure that the admin might create again.
  try {
    const deliveries = await getPrisma().bannerPushDelivery.findMany({
      where: {
        bannerId,
        completedAt: null,
        nextAttemptAt: { lte: new Date() },
      },
      select: { id: true, attempts: true },
      orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
      take: 100,
    });
    const results = await Promise.allSettled(
      deliveries.map((delivery) =>
        usesLocalWorker()
          ? enqueueJob(
              "banner-notification",
              { deliveryId: delivery.id },
              `banner:${delivery.id}:${delivery.attempts}:${Math.floor(Date.now() / 60_000)}`,
            )
          : deliverBannerPush(delivery.id),
      ),
    );
    if (results.some((result) => result.status === "rejected"))
      throw new Error("Banner push dispatch failed");
  } catch {
    console.warn("Banner pushes will retry from the saved delivery queue");
  }
}

export async function recoverBannerPushes() {
  await dispatchBannerPushes();
  await getPrisma().bannerPushDelivery.deleteMany({
    where: { completedAt: { lt: new Date(Date.now() - 7 * 86400_000) } },
  });
}
