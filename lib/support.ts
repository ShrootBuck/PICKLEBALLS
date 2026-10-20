import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { getPrisma } from "@/lib/prisma";
import { realtimeChannel } from "@/lib/realtime-types";
import { releaseCommit } from "@/lib/release-id";
import { superAdminUserFilter } from "@/lib/super-admin-policy";
import {
  type SupportList,
  type SupportListItem,
  type SupportMessage,
  type SupportThread,
  supportActionSchema,
  supportContextSchema,
  supportCreateSchema,
  supportListSchema,
  supportMessageSchema,
} from "@/lib/support-types";
import { serializable } from "@/lib/transaction";

// Constructed only after session and (for the admin API) admin authorization.
export type SupportActor = { userId: string; admin: boolean };
const person = { id: true, name: true, image: true, initials: true } as const;
const messageInclude = {
  author: { select: person },
  attachments: { select: { id: true, name: true } },
} satisfies Prisma.SupportMessageInclude;
const listInclude = {
  user: { select: person },
  messages: {
    where: { internal: false, system: false },
    orderBy: { sequence: "desc" as const },
    take: 1,
    select: { body: true },
  },
} satisfies Prisma.SupportThreadInclude;
type ThreadRow = Prisma.SupportThreadGetPayload<{
  include: typeof listInclude;
}>;
const visibleTo = (actor: SupportActor): Prisma.SupportThreadWhereInput =>
  actor.admin ? {} : { userId: actor.userId };

function listItem(row: ThreadRow, admin: boolean): SupportListItem {
  return {
    id: row.id,
    subject: row.subject,
    category: row.category,
    status: row.status,
    priority: admin && row.priority,
    needsReply: admin && row.needsReply,
    unread: admin ? row.adminUnread : row.userUnread,
    createdAt: row.createdAt.toISOString(),
    lastMessageAt: row.lastMessageAt.toISOString(),
    user: row.user,
    preview: row.messages[0]?.body.slice(0, 180) || "Screenshot attached",
  };
}
const messageItem = (
  row: Prisma.SupportMessageGetPayload<{ include: typeof messageInclude }>,
): SupportMessage => ({
  id: row.id,
  clientId: row.clientId,
  sequence: row.sequence,
  body: row.body,
  staff: row.staff,
  internal: row.internal,
  system: row.system,
  createdAt: row.createdAt.toISOString(),
  author: row.author,
  attachments: row.attachments,
});

async function requireThread(
  tx: Prisma.TransactionClient,
  actor: SupportActor,
  id: string,
) {
  const row = await tx.supportThread.findFirst({
    where: { id, ...visibleTo(actor) },
  });
  if (!row) throw new DomainError("Conversation not found.", 404);
  return row;
}

async function notify(
  tx: Prisma.TransactionClient,
  threadId: string,
  userId?: string,
) {
  const staff = await tx.user.findMany({
    where: superAdminUserFilter,
    select: { id: true },
  });
  for (const id of new Set([
    ...staff.map((user) => user.id),
    ...(userId ? [userId] : []),
  ])) {
    await tx.$executeRaw`SELECT pg_notify(${realtimeChannel}, ${JSON.stringify({ scope: "user", id, event: { type: "support", threadId } })})`;
  }
  return staff;
}

async function attach(
  tx: Prisma.TransactionClient,
  actor: SupportActor,
  messageId: string,
  ids: string[],
) {
  const unique = [...new Set(ids)];
  const result = await tx.supportAttachment.updateMany({
    where: {
      id: { in: unique },
      ownerId: actor.userId,
      ready: true,
      messageId: null,
      createdAt: { gt: new Date(Date.now() - 24 * 60 * 60_000) },
    },
    data: { messageId },
  });
  if (result.count !== unique.length)
    throw new DomainError(
      "A screenshot is unavailable. Remove it and attach it again.",
    );
}

async function pushRows(
  tx: Prisma.TransactionClient,
  messageId: string,
  recipientIds: string[],
  senderId: string,
) {
  await tx.supportPushDelivery.createMany({
    data: [...new Set(recipientIds)]
      .filter((id) => id !== senderId)
      .map((recipientId) => ({ messageId, recipientId })),
    skipDuplicates: true,
  });
}

export async function supportCounts(actor: SupportActor) {
  const scope = visibleTo(actor);
  const [open, needsReply, unread] = await Promise.all([
    getPrisma().supportThread.count({ where: { ...scope, status: "OPEN" } }),
    actor.admin
      ? getPrisma().supportThread.count({
          where: { status: "OPEN", needsReply: true },
        })
      : 0,
    getPrisma().supportThread.count({
      where: {
        ...scope,
        ...(actor.admin ? { adminUnread: true } : { userUnread: true }),
      },
    }),
  ]);
  return { open, needsReply, unread };
}

export async function supportList(
  actor: SupportActor,
  raw: unknown,
): Promise<SupportList> {
  const parsed = supportListSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError("Invalid inbox filters.");
  const { q, filter, category, page } = parsed.data;
  if (!actor.admin && filter === "needs-reply")
    throw new DomainError("Invalid inbox filter.");
  const where: Prisma.SupportThreadWhereInput = {
    ...visibleTo(actor),
    category,
    ...(filter === "open" || filter === "needs-reply"
      ? { status: "OPEN" }
      : {}),
    ...(filter === "resolved" ? { status: "RESOLVED" } : {}),
    ...(filter === "needs-reply" ? { needsReply: true } : {}),
    ...(filter === "unread"
      ? actor.admin
        ? { adminUnread: true }
        : { userUnread: true }
      : {}),
    ...(q
      ? {
          OR: [
            { subject: { contains: q, mode: "insensitive" } },
            {
              messages: {
                some: {
                  internal: false,
                  body: { contains: q, mode: "insensitive" },
                },
              },
            },
            ...(actor.admin
              ? [
                  {
                    user: {
                      name: { contains: q, mode: "insensitive" as const },
                    },
                  },
                ]
              : []),
          ],
        }
      : {}),
  };
  const [rows, counts] = await Promise.all([
    getPrisma().supportThread.findMany({
      where,
      include: listInclude,
      orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      skip: page * 30,
      take: 31,
    }),
    supportCounts(actor),
  ]);
  return {
    items: rows.slice(0, 30).map((row) => listItem(row, actor.admin)),
    hasMore: rows.length > 30,
    counts,
  };
}

export async function supportThread(
  actor: SupportActor,
  id: string,
  before?: number,
): Promise<SupportThread> {
  const row = await getPrisma().supportThread.findFirst({
    where: { id, ...visibleTo(actor) },
    include: listInclude,
  });
  if (!row) throw new DomainError("Conversation not found.", 404);
  const messages = await getPrisma().supportMessage.findMany({
    where: {
      threadId: id,
      ...(actor.admin ? {} : { internal: false }),
      ...(before ? { sequence: { lt: before } } : {}),
    },
    orderBy: { sequence: "desc" },
    take: 51,
    include: messageInclude,
  });
  const context = supportContextSchema.safeParse(row.context);
  return {
    ...listItem(row, actor.admin),
    sequence: row.sequence,
    context: context.success ? context.data : null,
    release: row.release,
    messages: messages.slice(0, 50).reverse().map(messageItem),
    hasEarlier: messages.length > 50,
  };
}

export async function createSupportThread(actor: SupportActor, raw: unknown) {
  const parsed = supportCreateSchema.safeParse(raw);
  if (!parsed.success)
    throw new DomainError(
      "Add a subject and message, with up to three screenshots.",
    );
  const input = parsed.data;
  const existing = () =>
    getPrisma().supportThread.findUnique({
      where: {
        userId_clientId: { userId: actor.userId, clientId: input.clientId },
      },
    });
  const prior = await existing();
  if (prior) return { id: prior.id };
  try {
    return await serializable(async (tx) => {
      const row = await tx.supportThread.create({
        data: {
          userId: actor.userId,
          clientId: input.clientId,
          subject: input.subject,
          category: input.category,
          context: input.context,
          release: releaseCommit?.slice(0, 100),
          sequence: 1,
          messages: {
            create: {
              authorId: actor.userId,
              clientId: input.clientId,
              sequence: 1,
              body: input.body,
            },
          },
        },
        include: { messages: { select: { id: true } } },
      });
      const messageId = row.messages[0].id;
      await attach(tx, actor, messageId, input.attachmentIds);
      const staff = await notify(tx, row.id, actor.userId);
      await pushRows(
        tx,
        messageId,
        staff.map((user) => user.id),
        actor.userId,
      );
      return { id: row.id };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const row = await existing();
      if (row) return { id: row.id };
    }
    throw error;
  }
}

export async function replyToSupport(
  actor: SupportActor,
  id: string,
  raw: unknown,
) {
  const parsed = supportMessageSchema.safeParse(raw);
  if (!parsed.success)
    throw new DomainError("Write a message or attach up to three screenshots.");
  const input = parsed.data;
  if (!actor.admin && (input.internal || input.resolve))
    throw new DomainError("Not allowed.", 403);
  if (input.internal && (input.attachmentIds.length || input.resolve))
    throw new DomainError("Internal notes can only contain text.");
  return serializable(async (tx) => {
    const thread = await requireThread(tx, actor, id);
    const prior = await tx.supportMessage.findUnique({
      where: {
        threadId_authorId_clientId: {
          threadId: id,
          authorId: actor.userId,
          clientId: input.clientId,
        },
      },
    });
    if (prior) return { id: prior.id };
    const updated = await tx.supportThread.update({
      where: { id },
      data: {
        sequence: { increment: 1 },
        ...(!input.internal
          ? {
              lastMessageAt: new Date(),
              status: input.resolve ? "RESOLVED" : "OPEN",
              needsReply: !actor.admin,
              userUnread: actor.admin,
              adminUnread: !actor.admin,
            }
          : {}),
      },
    });
    const message = await tx.supportMessage.create({
      data: {
        threadId: id,
        authorId: actor.userId,
        clientId: input.clientId,
        sequence: updated.sequence,
        body: input.body,
        staff: actor.admin,
        internal: input.internal,
      },
    });
    await attach(tx, actor, message.id, input.attachmentIds);
    const staff = await notify(
      tx,
      id,
      input.internal ? undefined : thread.userId,
    );
    if (!input.internal)
      await pushRows(
        tx,
        message.id,
        actor.admin ? [thread.userId] : staff.map((user) => user.id),
        actor.userId,
      );
    return { id: message.id };
  });
}

export async function changeSupportThread(
  actor: SupportActor,
  id: string,
  raw: unknown,
) {
  const parsed = supportActionSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError("Invalid conversation update.");
  const input = parsed.data;
  return serializable(async (tx) => {
    const thread = await requireThread(tx, actor, id);
    if (input.action === "read") {
      // An old tab must not mark a reply it has never seen as read.
      const result = await tx.supportThread.updateMany({
        where: {
          id,
          sequence: input.through,
          ...(actor.admin ? { adminUnread: true } : { userUnread: true }),
        },
        data: actor.admin ? { adminUnread: false } : { userUnread: false },
      });
      if (result.count) await notify(tx, id, thread.userId);
    } else if (input.action === "priority") {
      if (!actor.admin) throw new DomainError("Not allowed.", 403);
      await tx.supportThread.update({
        where: { id },
        data: { priority: input.priority },
      });
      await notify(tx, id);
    } else {
      const prior = await tx.supportMessage.findUnique({
        where: {
          threadId_authorId_clientId: {
            threadId: id,
            authorId: actor.userId,
            clientId: input.clientId,
          },
        },
      });
      if (prior || thread.status === input.status) return { ok: true };
      const updated = await tx.supportThread.update({
        where: { id },
        data: {
          status: input.status,
          sequence: { increment: 1 },
          lastMessageAt: new Date(),
          needsReply: input.status === "OPEN" && !actor.admin,
          userUnread: actor.admin,
          adminUnread: !actor.admin,
        },
      });
      const message = await tx.supportMessage.create({
        data: {
          threadId: id,
          authorId: actor.userId,
          clientId: input.clientId,
          sequence: updated.sequence,
          body:
            input.status === "OPEN"
              ? "Conversation reopened."
              : "Conversation resolved.",
          staff: actor.admin,
          system: true,
        },
      });
      const staff = await notify(tx, id, thread.userId);
      await pushRows(
        tx,
        message.id,
        actor.admin ? [thread.userId] : staff.map((user) => user.id),
        actor.userId,
      );
    }
    return { ok: true };
  });
}
