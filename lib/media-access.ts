import "server-only";
import { visibility } from "@/lib/moderation";
import { getPrisma } from "@/lib/prisma";
import { immutableImageResponse } from "@/lib/r2";
import { getRequestMembership } from "@/lib/request";

// Shared by files and playback tickets. Never authorize by ID alone.
export async function authorizedMedia(headers: Headers, id: string) {
  const prisma = getPrisma();
  const media = await prisma.mediaUpload.findUnique({ where: { id } });
  if (!media?.ready || !media.circleId) return null;
  const auth = await getRequestMembership(headers);
  if (!auth || auth.membership.circleId !== media.circleId) return null;
  const circleId = auth.membership.circleId;
  const hidden = await visibility(auth.session.user.id, circleId);
  if (hidden.users.includes(media.ownerId)) return null;
  const [post, reply, screenTime] = await Promise.all([
    prisma.post.findFirst({
      where: {
        id: { notIn: hidden.ids("post") },
        circleId,
        mediaIds: { has: id },
      },
      select: { id: true },
    }),
    prisma.socialReply.findFirst({
      where: {
        id: { notIn: hidden.ids("reply") },
        OR: [{ postId: { not: null } }, { commitmentId: { not: null } }],
        circleId,
        mediaIds: { has: id },
      },
      select: { id: true },
    }),
    // A screenshot being read is visible to its owner before it posts.
    prisma.screenTimeReading.findFirst({
      where: { mediaId: id, circleId, userId: auth.session.user.id },
      select: { id: true },
    }),
  ]);
  return post || reply || screenTime ? media : null;
}

export function ownedMediaScope(userId: string, circleId: string) {
  return { ownerId: userId, circleId };
}

export async function proofPhotoResponse(
  proofId: string,
  circleId: string,
  viewerId: string | null,
) {
  const hidden =
    viewerId !== null ? await visibility(viewerId, circleId) : null;
  const image = await getPrisma().taskProofImage.findFirst({
    where: {
      proofId,
      proof: {
        post: {
          circleId,
          ...(hidden && {
            authorId: { notIn: hidden.users },
            id: { notIn: hidden.ids("post") },
          }),
        },
      },
    },
  });
  if (!image) return null;
  if (image.objectKey)
    return immutableImageResponse(image.objectKey, image.mimeType);
  if (!image.data) return null;
  return new Response(image.data, {
    headers: {
      "content-type": image.mimeType,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
