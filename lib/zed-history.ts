import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { getPrisma } from "@/lib/prisma";
import { type ZedClock, zedHistoryPage } from "@/lib/zed-context";

const contentSelect = {
  id: true,
  body: true,
  senderId: true,
  sender: { select: { name: true } },
  createdAt: true,
  mediaIds: true,
} satisfies Prisma.DirectMessageSelect;

const historySelect = {
  ...contentSelect,
  sequence: true,
  replyToId: true,
  replyTo: {
    select: {
      ...contentSelect,
      conversationId: true,
      sequence: true,
      deletedAt: true,
    },
  },
  reactions: {
    take: 31,
    orderBy: { userId: "asc" },
    select: { emoji: true, user: { select: { name: true } } },
  },
  poll: {
    select: {
      question: true,
      closedAt: true,
      options: {
        orderBy: { position: "asc" },
        select: { label: true, _count: { select: { votes: true } } },
      },
    },
  },
} satisfies Prisma.DirectMessageSelect;

export type ZedHistoryScope = {
  conversationId: string;
  circleId: string;
  userId: string;
  sequence: number;
};

function scopeWhere(scope: ZedHistoryScope): Prisma.DirectMessageWhereInput {
  return {
    conversationId: scope.conversationId,
    conversation: {
      circleId: scope.circleId,
      circle: { memberships: { some: { userId: scope.userId } } },
    },
    deletedAt: null,
    sequence: { lte: scope.sequence },
  };
}

export async function readZedHistory(
  scope: ZedHistoryScope,
  {
    take,
    where = {},
  }: { take: number; where?: Prisma.DirectMessageWhereInput },
) {
  const rows = await getPrisma().directMessage.findMany({
    where: { AND: [scopeWhere(scope), where] },
    orderBy: { sequence: "desc" },
    take,
    select: historySelect,
  });
  return rows.map((row) => ({
    ...row,
    // A reply target is not permission to cross the conversation boundary.
    replyTo:
      row.replyTo &&
      !row.replyTo.deletedAt &&
      row.replyTo.conversationId === scope.conversationId &&
      row.replyTo.sequence <= scope.sequence
        ? row.replyTo
        : null,
  }));
}

export function createZedHistoryTools(scope: ZedHistoryScope, clock: ZedClock) {
  let reads = 0;
  const maxReads = 8;
  const budget = 24_000;
  async function anchor(id: string) {
    return getPrisma().directMessage.findFirst({
      where: { AND: [scopeWhere(scope), { id }] },
      select: { sequence: true },
    });
  }
  return {
    read_chat_history: tool({
      description:
        "Read this group's earlier messages with dates, elapsed times, quoted replies, reactions and polls. With no ID, returns the latest page ending at the request. Use beforeMessageId to page backwards. Use aroundMessageId to inspect a search hit or quoted message and its surrounding conversation. Never infer adjacency from search hits.",
      inputSchema: z.object({
        beforeMessageId: z.string().min(1).max(200).optional(),
        aroundMessageId: z.string().min(1).max(200).optional(),
      }),
      execute: async ({ beforeMessageId, aroundMessageId }) => {
        if (++reads > maxReads)
          return {
            error:
              "History lookup budget reached. Answer from the evidence already loaded.",
          };
        if (beforeMessageId && aroundMessageId)
          return { error: "Use beforeMessageId or aroundMessageId, not both." };
        const id = beforeMessageId ?? aroundMessageId;
        const target = id ? await anchor(id) : null;
        if (id && !target)
          return { error: "Message unavailable in this group history." };
        const rows = await readZedHistory(scope, {
          take: 41,
          where: target
            ? {
                sequence: beforeMessageId
                  ? { lt: target.sequence }
                  : {
                      gte: Math.max(1, target.sequence - 20),
                      lte: target.sequence + 20,
                    },
              }
            : {},
        });
        let page = zedHistoryPage(rows, clock, { maxMessages: 40, budget });
        // Around a long message, reserve space for the requested anchor before
        // adding following messages. Otherwise the budget could hide the hit.
        if (
          aroundMessageId &&
          !page.messages.some((row) => row.id === aroundMessageId)
        ) {
          page = zedHistoryPage(
            rows.filter((row) => row.sequence <= (target?.sequence ?? 0)),
            clock,
            { maxMessages: 40, budget },
          );
        }
        if (aroundMessageId && page.messages.length && !page.hasMore) {
          page.hasMore = Boolean(
            await getPrisma().directMessage.findFirst({
              where: {
                AND: [
                  scopeWhere(scope),
                  { sequence: { lt: page.messages[0].sequence } },
                ],
              },
              select: { id: true },
            }),
          );
        }
        return page;
      },
    }),
    search_chat_history: tool({
      description:
        "Search this group's message text and speaker names for a word or phrase, case-insensitive. Use a person's name to find their messages, or short distinctive words from the user's reference. Read around a match to understand the timeline. Results are matches, not consecutive messages. Paginate using beforeMessageId.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(200),
        beforeMessageId: z.string().min(1).max(200).optional(),
      }),
      execute: async ({ query, beforeMessageId }) => {
        if (++reads > maxReads)
          return {
            error:
              "History lookup budget reached. Answer from the evidence already loaded.",
          };
        const target = beforeMessageId ? await anchor(beforeMessageId) : null;
        if (beforeMessageId && !target)
          return { error: "Message unavailable in this group history." };
        const rows = await readZedHistory(scope, {
          take: 21,
          where: {
            OR: [
              { body: { contains: query, mode: "insensitive" } },
              { sender: { name: { contains: query, mode: "insensitive" } } },
            ],
            ...(target ? { sequence: { lt: target.sequence } } : {}),
          },
        });
        return zedHistoryPage(rows, clock, {
          maxMessages: 20,
          budget,
          contiguous: false,
        });
      },
    }),
  };
}
