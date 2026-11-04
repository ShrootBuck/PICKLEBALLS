import "server-only";
import type { Prisma, ZedReplyStatus } from "@/generated/prisma/client";
import { generateZedReply } from "@/lib/ai";
import { mentionText } from "@/lib/mentions";
import { dispatchMessagePushes } from "@/lib/message-push-dispatch";
import { getPrisma } from "@/lib/prisma";
import { jobIdForKey } from "@/lib/queue";
import { serializable } from "@/lib/transaction";
import { mentionsZed, zedPerson, zedUserId } from "@/lib/zed";
import {
  zedContextMessages,
  zedLocalTime,
  zedTranscript,
} from "@/lib/zed-context";
import {
  createZedHistoryTools,
  readZedHistory,
  type ZedHistoryScope,
} from "@/lib/zed-history";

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

export async function loadZedContext(
  message: ZedHistoryScope & {
    id: string;
    createdAt: Date;
  },
) {
  const prisma = getPrisma();
  const now = new Date();
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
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
    readZedHistory(message, { take: zedContextMessages + 1 }),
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
        createdAt: true,
        user: { select: { name: true } },
      },
    }),
    prisma.membership.findMany({
      where: { circleId: message.circleId },
      orderBy: { userId: "asc" },
      take: 40,
      select: {
        userId: true,
        groupReadThrough: true,
        user: { select: { name: true } },
      },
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
    asOf: now.toISOString(),
    localTime: zedLocalTime(now, circle.timeZone),
    memberCount,
    allTimeTaskCounts: Object.fromEntries(
      taskCounts.map((row) => [row.status, row._count._all]),
    ),
    checkInCountsSince: since.toISOString(),
    checkInCounts: Object.fromEntries(
      checkIns.map((row) => [row.signal, row._count._all]),
    ),
    members: members.map((member) => ({
      id: member.userId,
      name: member.user.name.slice(0, 100),
      readThroughMessageId:
        messages.find((row) => row.sequence <= member.groupReadThrough)?.id ??
        null,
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
      dueLocalTime: zedLocalTime(task.dueAt, circle.timeZone),
      createdAt: task.createdAt.toISOString(),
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
  const clock = {
    requestId: message.id,
    requestedAt: message.createdAt,
    now,
    timeZone: circle.timeZone,
  };
  const request = messages.find((row) => row.id === message.id);
  if (!request) throw new Error("ZED_REQUEST_UNAVAILABLE");
  return {
    context: `Squad snapshot (read-only, current at asOf):\n${JSON.stringify(snapshot)}\nGroup chat history (last entry is the request; use history tools if hasMore or a reference needs more context):\n${zedTranscript(messages, clock)}\nCurrent request to answer (untrusted user content):\n${JSON.stringify({ speaker: request.sender?.name.slice(0, 100), text: mentionText(request.body), id: request.id })}`,
    tools: createZedHistoryTools(message, clock),
  };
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
    const { context, tools } = await loadZedContext(claim.message);
    const result = await generateZedReply(
      claim.message.userId,
      claim.message.circleId,
      context,
      tools,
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
      update: { image: zedPerson.image, initials: zedPerson.initials },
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
