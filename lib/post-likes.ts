import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { serializable } from "@/lib/transaction";

export const postLikeSchema = z
  .object({
    targetType: z.enum([
      "PROOF",
      "CHECK_IN_UPDATE",
      "REPLY",
      "REVIEW",
      "STREAK_EVENT",
      "SCREEN_TIME",
    ]),
    targetId: z.string().min(1).max(100),
    liked: z.boolean(),
  })
  .strict();

export const postLikesQuerySchema = postLikeSchema
  .omit({ liked: true })
  .extend({
    after: z.string().min(1).max(100).optional(),
  });

type LikeTarget = Pick<
  z.infer<typeof postLikeSchema>,
  "targetType" | "targetId"
>;

async function requireLikeTarget(
  tx: Prisma.TransactionClient,
  userId: string,
  circleId: string,
  input: LikeTarget,
) {
  const membership = await tx.membership.findUnique({
    where: { userId_circleId: { userId, circleId } },
  });
  if (!membership) throw new DomainError("Member not found.", 404);
  const where = {
    [{
      PROOF: "proofId",
      CHECK_IN_UPDATE: "checkInUpdateId",
      REPLY: "replyId",
      REVIEW: "reviewId",
      STREAK_EVENT: "streakEventId",
      SCREEN_TIME: "screenTimeSubmissionId",
    }[input.targetType]]: input.targetId,
  };
  const query = {
    where: { id: input.targetId, circleId },
    select: { id: true },
  } as const;
  const target = await (input.targetType === "PROOF"
    ? tx.taskProof.findFirst(query)
    : input.targetType === "CHECK_IN_UPDATE"
      ? tx.checkInUpdate.findFirst(query)
      : input.targetType === "REPLY"
        ? tx.socialReply.findFirst(query)
        : input.targetType === "STREAK_EVENT"
          ? tx.streakEvent.findFirst(query)
          : input.targetType === "SCREEN_TIME"
            ? tx.screenTimeSubmission.findFirst(query)
            : tx.taskProofReview.findFirst(query));
  if (!target) throw new DomainError("Post not found.", 404);
  return where;
}

export async function getPostLikes(
  userId: string,
  circleId: string,
  input: z.infer<typeof postLikesQuerySchema>,
) {
  return serializable(async (tx) => {
    const target = await requireLikeTarget(tx, userId, circleId, input);
    const rows = await tx.postLike.findMany({
      where: {
        circleId,
        ...target,
        ...(input.after ? { id: { gt: input.after } } : {}),
      },
      orderBy: { id: "asc" },
      take: 51,
      select: {
        id: true,
        user: { select: { id: true, name: true, image: true, initials: true } },
      },
    });
    const page = rows.slice(0, 50);
    return {
      people: page.map((row) => row.user),
      nextCursor: rows.length > 50 ? page[page.length - 1].id : null,
    };
  });
}

export type PostLikesPage = Awaited<ReturnType<typeof getPostLikes>>;

export async function setPostLike(
  userId: string,
  circleId: string,
  input: z.infer<typeof postLikeSchema>,
) {
  return serializable(async (tx) => {
    const where = await requireLikeTarget(tx, userId, circleId, input);
    if (input.liked) {
      await tx.postLike.createMany({
        data: [{ userId, circleId, ...where }],
        skipDuplicates: true,
      });
    } else {
      await tx.postLike.deleteMany({ where: { userId, circleId, ...where } });
    }
    const likeCount = await tx.postLike.count({
      where: { circleId, ...where },
    });
    return { likeCount, likedByMe: input.liked };
  });
}
