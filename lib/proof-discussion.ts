import "server-only";
import { DomainError } from "@/lib/errors";
import { likeInclude, likeSummary } from "@/lib/like-summary";
import { assertInteractionVisible, visibility } from "@/lib/moderation";
import { getPrisma } from "@/lib/prisma";
import { socialAuthorSelect } from "@/lib/social-data";

// Keep reviews as reviews, but read their conversations alongside post comments.
export async function getProofDiscussion(
  circleId: string,
  proofId: string,
  before?: string,
  viewerId = "",
) {
  const prisma = getPrisma();
  const hidden = await visibility(viewerId, circleId);
  if (viewerId)
    await assertInteractionVisible(viewerId, circleId, "PROOF", proofId);
  const where = {
    circleId,
    authorId: { notIn: hidden.users },
    id: { notIn: hidden.ids("reply") },
    OR: [{ proofId }, { review: { proofId } }],
  };
  const cursor = before
    ? await prisma.socialReply.findFirst({
        where: { ...where, id: before },
        select: { id: true, createdAt: true },
      })
    : null;
  if (before && !cursor) throw new DomainError("Reply not found.", 404);
  const [rows, reviews] = await Promise.all([
    prisma.socialReply.findMany({
      where: {
        AND: [
          where,
          ...(cursor
            ? [
                {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                },
              ]
            : []),
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 51,
      include: {
        ...likeInclude(viewerId),
        author: { select: socialAuthorSelect },
        review: { select: { reviewer: { select: { name: true } } } },
      },
    }),
    prisma.taskProofReview.findMany({
      where: {
        circleId,
        proofId,
        id: { notIn: hidden.ids("review") },
        OR: [{ reviewerId: null }, { reviewerId: { notIn: hidden.users } }],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        ...likeInclude(viewerId),
        reviewer: { select: socialAuthorSelect },
      },
    }),
  ]);
  return {
    replies: rows.slice(0, 50).map(({ review, ...reply }) => ({
      ...reply,
      ...likeSummary(reply),
      createdAt: reply.createdAt.toISOString(),
      updatedAt: reply.updatedAt.toISOString(),
      replyContext: review
        ? `Reply to ${review.reviewer?.name ?? "Deleted member"}’s verdict`
        : undefined,
    })),
    hasMore: rows.length > 50,
    verdicts: reviews.map((review) => ({
      ...likeSummary(review),
      id: review.id,
      body: review.note ?? "",
      mediaIds: review.mediaIds,
      createdAt: review.createdAt.toISOString(),
      author: review.reviewer ?? {
        id: "deleted",
        name: "Deleted member",
        initials: "DM",
        image: null,
      },
      verdict: review.decision,
    })),
  };
}
