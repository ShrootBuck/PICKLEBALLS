import "server-only";
import type {
  PostKind as DatabasePostKind,
  Prisma,
} from "@/generated/prisma/client";
import type { PostKind } from "@/lib/social-types";
import { requiredApprovalsForCircle } from "@/lib/task-policy";

// Every feed item is a Post. Kind-specific details share the post's id.
export const postKinds = [
  "proof",
  "check-in",
  "streak",
  "screen-time",
] as const;

export const databasePostKind = {
  proof: "PROOF",
  "check-in": "CHECK_IN",
  streak: "STREAK",
  "screen-time": "SCREEN_TIME",
} as const satisfies Record<PostKind, DatabasePostKind>;

export const postKindOf = {
  PROOF: "proof",
  CHECK_IN: "check-in",
  STREAK: "streak",
  SCREEN_TIME: "screen-time",
} as const satisfies Record<DatabasePostKind, PostKind>;

export function isPostKind(value: unknown): value is PostKind {
  return postKinds.includes(value as PostKind);
}

// A new post needs every other member to sign off; solo circles verify on post.
export async function createPost(
  tx: Prisma.TransactionClient,
  data: {
    kind: DatabasePostKind;
    circleId: string;
    authorId: string;
    body?: string | null;
    mediaIds?: string[];
    createdAt?: Date;
    requiredApprovals?: number;
  },
) {
  const requiredApprovals =
    data.requiredApprovals ??
    requiredApprovalsForCircle(
      await tx.membership.count({ where: { circleId: data.circleId } }),
    );
  const createdAt = data.createdAt ?? new Date();
  return tx.post.create({
    data: {
      kind: data.kind,
      circleId: data.circleId,
      authorId: data.authorId,
      body: data.body ?? null,
      mediaIds: data.mediaIds ?? [],
      createdAt,
      reviewStartedAt: createdAt,
      requiredApprovals,
      reviewStatus: requiredApprovals === 0 ? "APPROVED" : "PENDING",
    },
  });
}

// Enough to name a post in notifications and activity.
export const postLabelSelect = {
  id: true,
  kind: true,
  authorId: true,
  circleId: true,
  author: { select: { name: true } },
  proof: { select: { commitment: { select: { id: true, title: true } } } },
  streakEvent: { select: { streak: { select: { title: true } } } },
} satisfies Prisma.PostSelect;

export type PostLabel = Prisma.PostGetPayload<{
  select: typeof postLabelSelect;
}>;

// “proof for “Run”, “check-in”, “streak “No soda””, “screen time”.
export function postNoun(
  post: Pick<PostLabel, "kind" | "proof" | "streakEvent">,
) {
  switch (post.kind) {
    case "PROOF":
      return `proof for “${post.proof?.commitment.title ?? "a task"}”`;
    case "CHECK_IN":
      return "check-in";
    case "STREAK":
      return `streak “${post.streakEvent?.streak.title ?? "a streak"}”`;
    case "SCREEN_TIME":
      return "screen time";
  }
}

// Events from private streaks are never posts, even if a streak changes later.
export const visiblePost = {
  OR: [
    { kind: { not: "STREAK" } },
    { streakEvent: { is: { streak: { visibility: "CIRCLE" } } } },
  ],
} satisfies Prisma.PostWhereInput;
