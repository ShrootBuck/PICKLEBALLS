import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { circleTimeZone } from "@/lib/circle-time";
import { DomainError } from "@/lib/errors";
import {
  encodeFeedCursor,
  type FeedCursor,
  parseFeedCursor,
} from "@/lib/feed-cursor";
import { postMediaIds } from "@/lib/media-policy";
import { visibility } from "@/lib/moderation";
import { awaitingReviewFrom, postReviewState } from "@/lib/post-approvals";
import { visiblePost } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";
import type {
  FeedPage,
  FeedPost,
  SocialMember,
  SocialTask,
} from "@/lib/social-types";
import { currentTaskFilter, shouldMarkMissed } from "@/lib/task-policy";
import { dateKey, requireDateKey } from "@/lib/time";

// Posts of every kind still waiting on this member's verdict.
export async function countProofsAwaitingVerdict(
  circleId: string,
  userId: string,
) {
  const hidden = await visibility(userId, circleId);
  return getPrisma().post.count({
    where: {
      circleId,
      AND: [
        awaitingReviewFrom(userId),
        {
          authorId: { notIn: hidden.users },
          id: { notIn: hidden.ids("post") },
        },
      ],
    },
  });
}

export const socialAuthorSelect = {
  id: true,
  name: true,
  image: true,
  initials: true,
} as const;
export const socialTaskInclude = {
  proofs: {
    where: { replacedById: null },
    orderBy: { post: { createdAt: "desc" } },
    take: 1,
    select: { id: true, post: { select: { reviewStatus: true } } },
  },
  recurringTask: { select: { id: true, weekdays: true } },
} as const;

export async function assertCircleMember(userId: string, circleId: string) {
  const member = await getPrisma().membership.findUnique({
    where: { userId_circleId: { userId, circleId } },
    select: { userId: true },
  });
  if (!member) throw new DomainError("Member not found.", 404);
}

export function toSocialTask(task: {
  id: string;
  title: string;
  day: Date;
  dueAt: Date;
  proofSubmittedAt?: Date | null;
  status: SocialTask["status"];
  proofs: {
    id: string;
    post: { reviewStatus: "PENDING" | "APPROVED" | "CHALLENGED" };
  }[];
  recurringTask?: { id: string; weekdays: number[] } | null;
}): SocialTask {
  return {
    id: task.id,
    title: task.title,
    day: task.day.toISOString().slice(0, 10),
    dueAt: task.dueAt.toISOString(),
    proofSubmittedAt: task.proofSubmittedAt?.toISOString() ?? null,
    status: shouldMarkMissed(
      task.status,
      task.dueAt,
      new Date(),
      task.proofSubmittedAt,
    )
      ? "MISSED"
      : task.status,
    proof: task.proofs[0]
      ? {
          id: task.proofs[0].id,
          reviewStatus: task.proofs[0].post.reviewStatus,
        }
      : null,
    repeat: task.recurringTask ?? null,
  };
}

export async function getSocialMembers(
  circleId: string,
  dayKey?: string,
  viewerId?: string,
): Promise<SocialMember[]> {
  const today = dateKey(await circleTimeZone(circleId));
  dayKey ??= today;
  const day = requireDateKey(dayKey);
  const hidden = viewerId ? await visibility(viewerId, circleId) : null;
  const rows = await getPrisma().membership.findMany({
    where: { circleId, userId: { notIn: hidden?.users ?? [] } },
    orderBy: { createdAt: "asc" },
    include: {
      user: {
        select: {
          ...socialAuthorSelect,
          commitments: {
            where: {
              circleId,
              ...(dayKey === today ? currentTaskFilter() : { day }),
            },
            orderBy: { createdAt: "asc" },
            include: socialTaskInclude,
          },
          checkIns: {
            where: { circleId, day },
            take: 1,
            select: {
              signal: true,
              blocker: true,
              updates: {
                where: { id: { notIn: hidden?.ids("post") ?? [] } },
                orderBy: [{ post: { createdAt: "desc" } }, { id: "desc" }],
                take: 1,
                select: { valence: true, post: { select: { body: true } } },
              },
            },
          },
        },
      },
    },
  });
  return rows.map(({ user, role, createdAt }) => ({
    id: user.id,
    name: user.name,
    image: user.image,
    initials: user.initials,
    role,
    joinedAt: createdAt.toISOString(),
    tasks: user.commitments.map(toSocialTask),
    signal: user.checkIns[0]?.signal ?? null,
    note:
      user.checkIns[0]?.updates[0]?.post.body ??
      user.checkIns[0]?.blocker ??
      null,
    valence: user.checkIns[0]?.updates[0]?.valence ?? null,
  }));
}

export async function getFeedPage({
  viewerId,
  circleId,
  cursor: rawCursor,
  memberId,
  limit = 20,
  ids,
  includeReplaced = false,
  pendingOnly = false,
  timelineOnly = false,
}: {
  viewerId: string;
  circleId: string;
  cursor?: string;
  memberId?: string;
  limit?: number;
  // Only these posts, of any kind.
  ids?: string[];
  includeReplaced?: boolean;
  pendingOnly?: boolean;
  timelineOnly?: boolean;
}): Promise<FeedPage> {
  await assertCircleMember(viewerId, circleId);
  if (memberId && memberId !== viewerId)
    await assertCircleMember(memberId, circleId);
  const scope = pendingOnly ? "!review" : timelineOnly ? "!timeline" : memberId;
  const cursor = rawCursor ? parseFeedCursor(rawCursor, circleId, scope) : null;
  if (rawCursor && !cursor) throw new DomainError("Invalid feed cursor.");
  const size = Math.max(1, Math.min(limit, 50));
  const items = await readPosts({
    viewerId,
    circleId,
    cursor,
    memberId,
    take: size + 1,
    ids,
    includeReplaced,
    pendingOnly,
    timelineOnly,
  });
  const page = items.slice(0, size);
  return {
    items: page,
    nextCursor:
      items.length > size
        ? encodeFeedCursor(page[page.length - 1], circleId, scope)
        : null,
  };
}

// One query for every kind of post, newest first.
async function readPosts({
  viewerId,
  circleId,
  cursor = null,
  memberId,
  take,
  ids,
  includeReplaced = false,
  pendingOnly = false,
  timelineOnly = false,
}: {
  viewerId: string;
  circleId: string;
  cursor?: FeedCursor | null;
  memberId?: string;
  take?: number;
  ids?: string[];
  includeReplaced?: boolean;
  pendingOnly?: boolean;
  timelineOnly?: boolean;
}): Promise<FeedPost[]> {
  const prisma = getPrisma();
  const hidden = await visibility(viewerId, circleId);
  const now = new Date();
  const filters: Prisma.PostWhereInput[] = [
    { authorId: { notIn: hidden.users }, id: { notIn: hidden.ids("post") } },
    visiblePost,
  ];
  if (memberId) filters.push({ authorId: memberId });
  if (ids) filters.push({ id: { in: ids } });
  if (!includeReplaced)
    filters.push({ NOT: { proof: { is: { replacedById: { not: null } } } } });
  if (pendingOnly) filters.push(awaitingReviewFrom(viewerId));
  if (timelineOnly) filters.push({ NOT: awaitingReviewFrom(viewerId) });
  if (cursor) {
    const time = new Date(cursor.time);
    filters.push({
      OR: [
        { createdAt: { lt: time } },
        { createdAt: time, id: { lt: cursor.id } },
      ],
    });
  }
  const [rows, memberCount] = await Promise.all([
    prisma.post.findMany({
      where: { circleId, AND: filters },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      include: feedPostInclude(viewerId, includeReplaced),
    }),
    prisma.membership.count({ where: { circleId } }),
  ]);
  const hiddenProofs = new Set(hidden.ids("post"));
  return rows.map((row) =>
    toFeedPost(row, viewerId, memberCount, now, hiddenProofs),
  );
}

function feedPostInclude(viewerId: string, includeReplaced: boolean) {
  return {
    author: { select: socialAuthorSelect },
    approvals: {
      select: {
        reviewerId: true,
        revision: true,
        active: true,
        decision: true,
        reviewer: { select: { name: true } },
      },
      orderBy: { createdAt: "asc" },
    },
    likes: { where: { userId: viewerId }, select: { id: true }, take: 1 },
    _count: { select: { likes: true, replies: true } },
    proof: {
      select: {
        commitmentId: true,
        image: { select: { proofId: true } },
        isLate: true,
        replacedById: true,
        replaces: includeReplaced ? { select: { id: true } } : false,
        commitment: {
          select: {
            title: true,
            dueAt: true,
            proofSubmittedAt: true,
            status: true,
          },
        },
      },
    },
    checkIn: {
      select: {
        checkInId: true,
        day: true,
        signal: true,
        valence: true,
        feelings: true,
        impacts: true,
        prompt: true,
      },
    },
    streakEvent: {
      select: {
        kind: true,
        streakId: true,
        count: true,
        costCents: true,
        units: true,
        streak: { select: { title: true, kind: true, unitLabel: true } },
      },
    },
    screenTime: {
      select: {
        weekStart: true,
        reading: { select: { dailyAverageMinutes: true } },
      },
    },
  } satisfies Prisma.PostInclude;
}

type FeedRow = Prisma.PostGetPayload<{
  include: ReturnType<typeof feedPostInclude>;
}>;

function toFeedPost(
  row: FeedRow,
  viewerId: string,
  memberCount: number,
  now: Date,
  hidden: Set<string>,
): FeedPost {
  const base = {
    id: row.id,
    circleId: row.circleId,
    createdAt: row.createdAt.toISOString(),
    author: row.author,
    body: row.body,
    mediaIds: postMediaIds(row.mediaIds, row.proof?.image),
    likeCount: row._count.likes,
    likedByMe: row.likes.length > 0,
    commentCount: row._count.replies,
    ...postReviewState(row, viewerId, memberCount, now),
  };
  if (row.proof) {
    const { proof } = row;
    const replaces =
      "replaces" in proof
        ? (proof.replaces as { id: string } | null | undefined)
        : undefined;
    return {
      ...base,
      kind: "proof",
      title: proof.commitment.title,
      commitmentId: proof.commitmentId,
      ...(replaces !== undefined && {
        previousAttemptId:
          replaces && !hidden.has(replaces.id) ? replaces.id : null,
        replacementId:
          proof.replacedById && !hidden.has(proof.replacedById)
            ? proof.replacedById
            : null,
      }),
      expired:
        proof.commitment.status === "MISSED" ||
        shouldMarkMissed(
          proof.commitment.status,
          proof.commitment.dueAt,
          now,
          proof.commitment.proofSubmittedAt,
        ),
      verifiedBy:
        row.approvals
          .filter(
            (approval) =>
              approval.active &&
              approval.decision === "APPROVED" &&
              approval.revision === row.revision,
          )
          .map((approval) => approval.reviewer?.name ?? "Deleted member")
          .join(", ") || null,
    };
  }
  if (row.checkIn)
    return {
      ...base,
      kind: "check-in",
      checkInId: row.checkIn.checkInId,
      day: row.checkIn.day.toISOString().slice(0, 10),
      signal: row.checkIn.signal,
      valence: row.checkIn.valence,
      feelings: row.checkIn.feelings,
      impacts: row.checkIn.impacts,
      prompt: row.body ? row.checkIn.prompt : null,
    };
  if (row.streakEvent)
    return {
      ...base,
      kind: "streak",
      event: row.streakEvent.kind,
      streakId: row.streakEvent.streakId,
      streakTitle: row.streakEvent.streak.title,
      streakKind: row.streakEvent.streak.kind,
      unitLabel: row.streakEvent.streak.unitLabel,
      count: row.streakEvent.count,
      costCents: row.streakEvent.costCents,
      units: row.streakEvent.units,
    };
  if (row.screenTime)
    return {
      ...base,
      kind: "screen-time",
      weekStart: row.screenTime.weekStart.toISOString().slice(0, 10),
      dailyAverageMinutes: row.screenTime.reading.dailyAverageMinutes,
    };
  throw new Error(`Post ${row.id} has no details.`);
}

// Posts of any kind by id, as the viewer sees them.
export async function getPosts(
  viewerId: string,
  circleId: string,
  ids: string[],
) {
  await assertCircleMember(viewerId, circleId);
  const posts = ids.length
    ? await readPosts({ viewerId, circleId, ids, includeReplaced: true })
    : [];
  return new Map(posts.map((post) => [post.id, post]));
}

// A single post of any kind, as the viewer sees it.
export async function getPost(viewerId: string, circleId: string, id: string) {
  return (await getPosts(viewerId, circleId, [id])).get(id) ?? null;
}
