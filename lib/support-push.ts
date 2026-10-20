import "server-only";
import { getNotificationPrefs } from "@/lib/notifications";
import { getPrisma } from "@/lib/prisma";
import { sendPushToUser } from "@/lib/push";
import { enqueueJob, usesLocalWorker } from "@/lib/queue";
import { isSuperAdmin } from "@/lib/super-admin-policy";

export async function deliverSupportPush(id: string) {
  const prisma = getPrisma();
  const now = new Date();
  const claimed = await prisma.supportPushDelivery.updateMany({
    where: { id, completedAt: null, nextAttemptAt: { lte: now } },
    data: {
      attempts: { increment: 1 },
      nextAttemptAt: new Date(now.getTime() + 2 * 60_000),
    },
  });
  if (!claimed.count) return { skipped: true };
  try {
    const delivery = await prisma.supportPushDelivery.findUnique({
      where: { id },
      include: { message: { include: { thread: true } } },
    });
    if (!delivery) return { skipped: true };
    const { message, recipientId } = delivery;
    const { thread } = message;
    const owner = recipientId === thread.userId;
    const eligible =
      !message.internal &&
      message.authorId !== recipientId &&
      message.createdAt.getTime() > now.getTime() - 86400_000 &&
      (owner
        ? message.staff && thread.userUnread
        : !message.staff &&
          thread.adminUnread &&
          (await isSuperAdmin(recipientId))) &&
      (await getNotificationPrefs(recipientId)).supportReplies;
    if (eligible)
      await sendPushToUser(
        recipientId,
        {
          title: owner ? "Pickle Balls replied" : "New help & feedback message",
          // Support reports may contain sensitive information. Keep lock-screen copy generic.
          body: owner
            ? "There's an update to your conversation."
            : "A conversation needs your attention.",
          url: `${owner ? "/help" : "/superadmin/feedback"}?thread=${encodeURIComponent(thread.id)}`,
          tag: `support:${message.id}`,
        },
        true,
      );
    await prisma.supportPushDelivery.updateMany({
      where: { id },
      data: { completedAt: new Date() },
    });
    return { sent: Boolean(eligible) };
  } catch (error) {
    const row = await prisma.supportPushDelivery.findUnique({ where: { id } });
    if (row)
      await prisma.supportPushDelivery.updateMany({
        where: { id, completedAt: null },
        data: {
          nextAttemptAt: new Date(
            Date.now() +
              Math.min(3600_000, 30_000 * 2 ** Math.min(row.attempts - 1, 7)),
          ),
        },
      });
    throw error;
  }
}

export async function dispatchSupportPushes() {
  const rows = await getPrisma().supportPushDelivery.findMany({
    where: { completedAt: null, nextAttemptAt: { lte: new Date() } },
    select: { id: true, attempts: true },
    orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
    take: 100,
  });
  const results = await Promise.allSettled(
    rows.map((row) =>
      usesLocalWorker()
        ? enqueueJob(
            "support-notification",
            { deliveryId: row.id },
            `support:${row.id}:${row.attempts}:${Math.floor(Date.now() / 60_000)}`,
          )
        : deliverSupportPush(row.id),
    ),
  );
  if (results.some((result) => result.status === "rejected"))
    console.warn("Support pushes will retry from the saved delivery queue");
}

export async function recoverSupportPushes() {
  await dispatchSupportPushes();
  await getPrisma().supportPushDelivery.deleteMany({
    where: { completedAt: { lt: new Date(Date.now() - 7 * 86400_000) } },
  });
}
