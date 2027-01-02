import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { postMediaIds } from "@/lib/media-policy";
import { reportsChanged } from "@/lib/moderation-realtime";
import type { ModerationKind, SafetyState } from "@/lib/moderation-types";
import { visiblePost } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";
import { isSuperAdmin } from "@/lib/super-admin-policy";

export async function blockedUserIds(
  viewerId: string,
  db: Prisma.TransactionClient = getPrisma(),
) {
  const rows = await db.userBlock.findMany({
    where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
    select: { blockerId: true, blockedId: true },
  });
  return rows.map((r) =>
    r.blockerId === viewerId ? r.blockedId : r.blockerId,
  );
}

function hiddenReports(viewerId: string, circleId: string) {
  return {
    circleId,
    OR: [{ status: "HIDDEN" }, { reporterId: viewerId, status: "PENDING" }],
  } satisfies Prisma.ContentReportWhereInput;
}

function notificationContentIds(row: {
  entityId?: string | null;
  data?: unknown;
}) {
  const data =
    row.data && typeof row.data === "object"
      ? (row.data as Record<string, unknown>)
      : {};
  return [row.entityId, data.replyId, data.reviewId, data.postId].filter(
    (id): id is string => typeof id === "string",
  );
}

export async function notificationContentHidden(
  row: {
    recipientId: string;
    circleId: string;
    entityId?: string | null;
    data?: unknown;
  },
  db: Prisma.TransactionClient,
) {
  const ids = notificationContentIds(row);
  if (!ids.length) return false;
  return Boolean(
    await db.contentReport.findFirst({
      where: {
        ...hiddenReports(row.recipientId, row.circleId),
        targetId: { in: ids },
      },
      select: { id: true },
    }),
  );
}

export async function notificationVisibility(
  viewerId: string,
  circleId: string,
) {
  const [users, reports] = await Promise.all([
    blockedUserIds(viewerId),
    getPrisma().contentReport.findMany({
      where: hiddenReports(viewerId, circleId),
      select: { targetId: true },
    }),
  ]);
  const hidden = new Set(reports.map((row) => row.targetId));
  return {
    users,
    includes: (row: { entityId?: string | null; data?: unknown }) =>
      !notificationContentIds(row).some((id) => hidden.has(id)),
  };
}

export async function visibility(viewerId: string, circleId: string) {
  const [users, reports] = await Promise.all([
    blockedUserIds(viewerId),
    getPrisma().contentReport.findMany({
      where: hiddenReports(viewerId, circleId),
      select: { targetKind: true, targetId: true },
    }),
  ]);
  return {
    users,
    ids: (kind: ModerationKind) =>
      reports.filter((r) => r.targetKind === kind).map((r) => r.targetId),
  };
}

export async function moderationTarget(
  circleId: string,
  kind: ModerationKind,
  id: string,
  db: Prisma.TransactionClient = getPrisma(),
) {
  const where = { id, circleId };
  if (kind === "reply") {
    const r = await db.socialReply.findFirst({
      where: {
        ...where,
        OR: [{ postId: { not: null } }, { commitmentId: { not: null } }],
      },
      select: { authorId: true, body: true, mediaIds: true },
    });
    return r && { authorId: r.authorId, text: r.body, mediaIds: r.mediaIds };
  }
  const post = await db.post.findFirst({
    where: { ...where, ...visiblePost },
    select: {
      kind: true,
      authorId: true,
      body: true,
      mediaIds: true,
      proof: {
        select: {
          image: { select: { proofId: true } },
          commitment: { select: { title: true } },
        },
      },
      streakEvent: { select: { streak: { select: { title: true } } } },
    },
  });
  if (!post) return null;
  const heading =
    post.proof?.commitment.title ??
    post.streakEvent?.streak.title ??
    (post.kind === "SCREEN_TIME" ? "Screen Time screenshot" : null);
  return {
    authorId: post.authorId,
    text:
      [heading, post.body].filter(Boolean).join(" · ") ||
      (post.kind === "CHECK_IN" ? "Check-in" : "Post"),
    mediaIds: postMediaIds(post.mediaIds, post.proof?.image),
  };
}

export async function safetyState(
  viewerId: string,
  circleId: string,
  owner: boolean,
): Promise<SafetyState> {
  const global = await isSuperAdmin(viewerId);
  const db = getPrisma();
  const [blocks, reports] = await Promise.all([
    db.userBlock.findMany({
      where: { blockerId: viewerId },
      select: { blocked: { select: { id: true, name: true } } },
      orderBy: { blocked: { name: "asc" } },
    }),
    global || owner
      ? db.contentReport.findMany({
          where: {
            ...(!global ? { circleId, authorId: { not: viewerId } } : {}),
            status: "PENDING",
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 30,
          include: {
            circle: { select: { name: true } },
            author: { select: { name: true } },
          },
        })
      : [],
  ]);
  const queue = await Promise.all(
    reports.map(async (r) => {
      const current = await moderationTarget(
        r.circleId,
        r.targetKind as ModerationKind,
        r.targetId,
      );
      return {
        id: r.id,
        circle: r.circle.name,
        author: r.author.name,
        kind: r.targetKind,
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
        text: current?.text ?? "Content was removed.",
        mediaIds: current?.mediaIds ?? [],
      };
    }),
  );
  return {
    blocked: blocks.map((b) => b.blocked),
    canModerate: global || owner,
    queue,
  };
}

export async function moderateReport(
  viewerId: string,
  circleId: string,
  owner: boolean,
  id: string,
  decision: "HIDDEN" | "DISMISSED",
) {
  const global = await isSuperAdmin(viewerId);
  if (!global && !owner)
    throw new DomainError("Moderator access required.", 403);
  const db = getPrisma();
  const report = await db.contentReport.findFirst({
    where: {
      id,
      ...(!global ? { circleId, authorId: { not: viewerId } } : {}),
      status: "PENDING",
    },
  });
  if (!report) throw new DomainError("Report is no longer pending.", 404);
  await db.$transaction(async (tx) => {
    const resolved = await tx.contentReport.updateManyAndReturn({
      where: {
        circleId: report.circleId,
        targetKind: report.targetKind,
        targetId: report.targetId,
        status: "PENDING",
      },
      data: { status: decision, resolvedAt: new Date() },
      select: { reporterId: true },
    });
    if (!resolved.length)
      throw new DomainError("Another moderator resolved this report.", 409);
    await reportsChanged(
      tx,
      report.circleId,
      report.authorId,
      resolved.flatMap(({ reporterId }) => (reporterId ? [reporterId] : [])),
      decision === "HIDDEN",
    );
  });
}

const interactionKinds: Record<string, ModerationKind> = {
  POST: "post",
  REPLY: "reply",
};
export async function assertInteractionVisible(
  viewer: string,
  circle: string,
  type: string,
  id: string,
  db: Prisma.TransactionClient = getPrisma(),
  missingMessage = "Post not found.",
) {
  const where = { id, circleId: circle };
  const kind = interactionKinds[type];
  let author: string | null | undefined;
  if (kind) {
    const target = await moderationTarget(circle, kind, id, db);
    if (!target) throw new DomainError(missingMessage, 404);
    author = target.authorId;
    const hidden = await db.contentReport.findFirst({
      where: {
        circleId: circle,
        targetKind: kind,
        targetId: id,
        OR: [{ status: "HIDDEN" }, { reporterId: viewer, status: "PENDING" }],
      },
      select: { id: true },
    });
    if (hidden) throw new DomainError(missingMessage, 404);
  } else if (type === "COMMITMENT") {
    const row = await db.commitment.findFirst({
      where,
      select: { userId: true },
    });
    if (!row) throw new DomainError(missingMessage, 404);
    author = row.userId;
  }
  if (author && (await isBlockedPair(viewer, author, db)))
    throw new DomainError(missingMessage, 404);
}

export async function isBlockedPair(
  a: string,
  b: string,
  db: Prisma.TransactionClient = getPrisma(),
) {
  if (a === b) return false;
  return Boolean(
    await db.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
      select: { blockedId: true },
    }),
  );
}
