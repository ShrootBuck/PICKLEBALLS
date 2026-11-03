import "server-only";
import type { Prisma, ZedReplyStatus } from "@/generated/prisma/client";
import { generateZedReply } from "@/lib/ai";
import { mentionText } from "@/lib/mentions";
import { dispatchMessagePushes } from "@/lib/message-push-dispatch";
import { getPrisma } from "@/lib/prisma";
import { jobIdForKey } from "@/lib/queue";
import { serializable } from "@/lib/transaction";
import { mentionsZed, zedPerson, zedUserId } from "@/lib/zed";
import { rollingZedContext, zedContextMessages } from "@/lib/zed-context";

const leaseMs = 3 * 60_000;
const maxAttempts = 3;

async function setState(
  tx: Prisma.TransactionClient,
  messageId: string,
  conversationId: string,
  status: ZedReplyStatus,
  errorCode: string | null = null,
) {
  await tx.zedReply.update({
    where: { messageId },
    data: { status, errorCode },
  });
  const chat = await tx.directConversation.update({
    where: { id: conversationId },
    data: { revision: { increment: 1 } },
  });
  // Existing message triggers and revision polling deliver status to every tab.
  await tx.directMessage.update({
    where: { id: messageId },
    data: { revision: chat.revision },
  });
}

async function eligible(tx: Prisma.TransactionClient, messageId: string) {
  const message = await tx.directMessage.findUnique({
    where: { id: messageId },
    include: { conversation: { select: { circleId: true } } },
  });
  const circleId = message?.conversation.circleId;
  if (
    !message ||
    message.deletedAt ||
    !circleId ||
    !message.senderId ||
    message.senderId === zedUserId ||
    !mentionsZed(message.body, circleId)
  )
    return null;
  if (
    !(await tx.membership.findUnique({
      where: { userId_circleId: { userId: message.senderId, circleId } },
      select: { userId: true },
    }))
  )
    return null;
  return { ...message, circleId, userId: message.senderId };
}

async function loadContext(message: {
  conversationId: string;
  circleId: string;
  sequence: number;
}) {
  const prisma = getPrisma();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60_000);
  const [
    circle,
    messages,
    taskCounts,
    recentTasks,
    members,
    memberCount,
    checkIns,
  ] = await Promise.all([
    prisma.circle.findUniqueOrThrow({
      where: { id: message.circleId },
      select: { name: true, timeZone: true },
    }),
    prisma.directMessage.findMany({
      where: {
        conversationId: message.conversationId,
        deletedAt: null,
        sequence: { lte: message.sequence },
      },
      orderBy: { sequence: "desc" },
      take: zedContextMessages,
      select: {
        id: true,
        senderId: true,
        sender: { select: { name: true } },
        body: true,
        createdAt: true,
        mediaIds: true,
        replyToId: true,
      },
    }),
    prisma.commitment.groupBy({
      by: ["status"],
      where: { circleId: message.circleId },
      _count: { _all: true },
    }),
    prisma.commitment.findMany({
      where: { circleId: message.circleId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 40,
      select: {
        title: true,
        status: true,
        dueAt: true,
        user: { select: { name: true } },
      },
    }),
    prisma.membership.findMany({
      where: { circleId: message.circleId },
      orderBy: { userId: "asc" },
      take: 40,
      select: { userId: true, user: { select: { name: true } } },
    }),
    prisma.membership.count({ where: { circleId: message.circleId } }),
    prisma.checkIn.groupBy({
      by: ["signal"],
      where: { circleId: message.circleId, day: { gte: since } },
      _count: { _all: true },
    }),
  ]);
  const perMember = await prisma.commitment.groupBy({
    by: ["userId", "status"],
    where: {
      circleId: message.circleId,
      userId: { in: members.map((member) => member.userId) },
    },
    _count: { _all: true },
  });
  const snapshot = {
    group: circle.name.slice(0, 100),
    timeZone: circle.timeZone,
    asOf: new Date().toISOString(),
    memberCount,
    allTimeTaskCounts: Object.fromEntries(
      taskCounts.map((row) => [row.status, row._count._all]),
    ),
    checkInCountsSince: since.toISOString(),
    checkInCounts: Object.fromEntries(
      checkIns.map((row) => [row.signal, row._count._all]),
    ),
    members: members.map((member) => ({
      name: member.user.name.slice(0, 100),
      allTimeTaskCounts: Object.fromEntries(
        perMember
          .filter((row) => row.userId === member.userId)
          .map((row) => [row.status, row._count._all]),
      ),
    })),
    recentTasks: recentTasks.map((task) => ({
      title: task.title,
      owner: task.user.name.slice(0, 100),
      status: task.status,
      dueAt: task.dueAt.toISOString(),
    })),
    listsMayBeTruncated: true,
  };
  // A separate budget prevents large squads from crowding out the conversation.
  while (
    JSON.stringify(snapshot).length > 16_000 &&
    snapshot.recentTasks.length
  )
    snapshot.recentTasks.pop();
  while (JSON.stringify(snapshot).length > 16_000 && snapshot.members.length)
    snapshot.members.pop();
  return `Squad snapshot (read-only):\n${JSON.stringify(snapshot)}\nRecent group chat, oldest first (last entry is the request):\n${rollingZedContext(messages)}`;
}

export async function replyAsZed(messageId: string) {
  const claim = await serializable(async (tx) => {
    const request = await tx.zedReply.findUnique({
      where: { messageId },
      include: { message: { select: { conversationId: true } } },
    });
    if (
      !request ||
      !["PENDING", "RUNNING"].includes(request.status) ||
      request.nextAttemptAt > new Date()
    )
      return null;
    const message = await eligible(tx, messageId);
    if (!message) {
      await setState(
        tx,
        messageId,
        request.message.conversationId,
        "CANCELLED",
      );
      return null;
    }
    if (request.attempts >= maxAttempts) {
      await setState(
        tx,
        messageId,
        message.conversationId,
        "FAILED",
        "TIMEOUT",
      );
      return null;
    }
    const updated = await tx.zedReply.update({
      where: { messageId },
      data: {
        attempts: { increment: 1 },
        nextAttemptAt: new Date(Date.now() + leaseMs),
      },
    });
    await setState(tx, messageId, message.conversationId, "RUNNING");
    return { message, attempt: updated.attempts };
  });
  if (!claim) return;
  let body: string;
  try {
    const result = await generateZedReply(
      claim.message.userId,
      claim.message.circleId,
      await loadContext(claim.message),
    );
    // Model output cannot forge profile mentions or notify people as a human.
    body = mentionText(result.reply).replace(/\s*—\s*/g, ", ");
  } catch (error) {
    await serializable(async (tx) => {
      const current = await tx.zedReply.findUnique({ where: { messageId } });
      if (current?.status !== "RUNNING" || current.attempts !== claim.attempt)
        return;
      await setState(
        tx,
        messageId,
        claim.message.conversationId,
        "FAILED",
        error instanceof Error && error.message === "AI_RATE_LIMIT"
          ? "AI_RATE_LIMIT"
          : "GENERATION_FAILED",
      );
    });
    return;
  }
  const replyId = await serializable(async (tx) => {
    const current = await tx.zedReply.findUnique({ where: { messageId } });
    if (current?.status !== "RUNNING" || current.attempts !== claim.attempt)
      return null;
    // Membership and deletion can change while the provider is working.
    const message = await eligible(tx, messageId);
    if (!message) {
      await setState(tx, messageId, claim.message.conversationId, "CANCELLED");
      return null;
    }
    await tx.user.upsert({
      where: { id: zedUserId },
      update: {},
      create: { ...zedPerson, email: "zed@assistant.pickle-balls.invalid" },
    });
    const chat = await tx.directConversation.update({
      where: { id: message.conversationId },
      data: {
        sequence: { increment: 1 },
        revision: { increment: 1 },
        lastMessageAt: new Date(),
      },
    });
    const reply = await tx.directMessage.create({
      data: {
        conversationId: chat.id,
        senderId: zedUserId,
        clientId: jobIdForKey("zed-reply", messageId),
        sequence: chat.sequence,
        revision: chat.revision,
        body,
        replyToId: messageId,
      },
    });
    const recipients = await tx.membership.findMany({
      where: { circleId: message.circleId },
      select: { userId: true },
    });
    await tx.messagePushDelivery.createMany({
      data: recipients.map(({ userId }) => ({
        messageId: reply.id,
        recipientId: userId,
      })),
    });
    await setState(tx, messageId, chat.id, "SUCCEEDED");
    return reply.id;
  });
  if (replyId)
    await dispatchMessagePushes(replyId).catch(() => {
      console.warn("Zed reply saved; push dispatch will retry");
    });
}
