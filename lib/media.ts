import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { maxMediaCount, mediaIdsSchema } from "@/lib/media-policy";

export async function claimMedia(
  transaction: Prisma.TransactionClient,
  ids: string[],
  ownerId: string,
  circleId: string,
  reservation?: string | { postId: string },
) {
  if (!mediaIdsSchema.safeParse(ids).success)
    throw new DomainError(`Choose up to ${maxMediaCount} attachments.`);
  if (!ids.length) return;
  const reservationId =
    typeof reservation === "string" ? reservation : reservation?.postId;
  if (typeof reservation === "object") {
    const member = await transaction.membership.findUnique({
      where: { userId_circleId: { userId: ownerId, circleId } },
      select: { userId: true },
    });
    if (!member)
      throw new DomainError("You are no longer in this circle.", 403);
    // Completion commits in the same transaction as the post and its attachments.
    const pending = await transaction.pendingMediaPost.updateMany({
      where: {
        id: reservation.postId,
        ownerId,
        circleId,
        dismissed: false,
        publishedAt: null,
      },
      data: { publishedAt: new Date(), input: {} },
    });
    if (!pending.count)
      throw new DomainError("This submission is closed.", 409);
  }
  const result = await transaction.mediaUpload.updateMany({
    where: {
      id: { in: ids },
      ownerId,
      circleId,
      ready: true,
      claimed: false,
      pendingProofId: reservationId ?? null,
    },
    data: { claimed: true, pendingProofId: null },
  });
  if (result.count !== ids.length)
    throw new DomainError(
      "Attachments are unavailable or already posted. Choose them again.",
      409,
    );
}
