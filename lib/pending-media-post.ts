import "server-only";
import { setTimeout } from "node:timers/promises";
import { DomainError } from "@/lib/errors";
import { startMediaProcessing } from "@/lib/media-dispatch";
import { completeMediaUpload } from "@/lib/media-multipart";
import { uploadLifetimeMs } from "@/lib/media-policy";
import { mediaPostSchema } from "@/lib/media-post-policy";
import { processImageMedia } from "@/lib/media-processing";
import { moodTone } from "@/lib/mood";
import { reviewPost } from "@/lib/post-approvals";
import { getPrisma } from "@/lib/prisma";
import { enqueueJob, usesLocalWorker } from "@/lib/queue";
import { createSocialReply } from "@/lib/social-replies";
import { reviewProof, setCheckIn } from "@/lib/tasks";
import { serializable } from "@/lib/transaction";

export async function queueMediaPost(
  ownerId: string,
  circleId: string,
  value: unknown,
) {
  const { data: post, success } = mediaPostSchema.safeParse(value);
  const mediaIds = post?.input.mediaIds;
  if (!success || !mediaIds?.some((id) => id.startsWith("v_")))
    throw new DomainError("Check your post and video attachments.");
  if (!usesLocalWorker())
    throw new DomainError(
      "Video processing is unavailable. Try again shortly.",
      503,
    );

  const prisma = getPrisma();
  const scope = { ownerId, circleId };
  const existing = {
    ...scope,
    kind: post.kind,
    mediaIds: { equals: mediaIds },
    dismissed: false,
  };
  const prior = await prisma.pendingMediaPost.findFirst({ where: existing });
  if (prior) return prior;
  const media = await prisma.mediaUpload.findMany({
    where: { ...scope, id: { in: mediaIds } },
  });
  if (
    media.length !== mediaIds.length ||
    media.some((file) => file.claimed || file.pendingProofId)
  ) {
    const duplicate = await prisma.pendingMediaPost.findFirst({
      where: existing,
    });
    if (duplicate) return duplicate;
    throw new DomainError(
      "Attachments are unavailable or already posted. Choose them again.",
      409,
    );
  }
  await Promise.all(
    media.map(async (file) => {
      if (file.ready || file.uploadedAt) return;
      if (Date.now() - file.createdAt.getTime() > uploadLifetimeMs)
        throw new DomainError("Upload expired. Choose the file again.");
      await completeMediaUpload(file);
    }),
  );

  return serializable(async (tx) => {
    const duplicate = await tx.pendingMediaPost.findFirst({ where: existing });
    if (duplicate) return duplicate;
    const member = await tx.membership.findUnique({
      where: { userId_circleId: { userId: ownerId, circleId } },
      select: { userId: true },
    });
    if (!member)
      throw new DomainError("You are no longer in this circle.", 403);
    const pending = await tx.pendingMediaPost.create({
      data: { ...scope, kind: post.kind, input: post.input, mediaIds },
    });
    // The existing reservation field also prevents older clients from claiming these files.
    const attachments = await tx.mediaUpload.updateMany({
      where: {
        ...scope,
        id: { in: mediaIds },
        claimed: false,
        pendingProofId: null,
      },
      data: { pendingProofId: pending.id },
    });
    if (attachments.count !== mediaIds.length)
      throw new DomainError(
        "Attachments are unavailable or already posted. Choose them again.",
        409,
      );
    await tx.mediaUpload.updateMany({
      where: { pendingProofId: pending.id, uploadedAt: null, ready: false },
      data: { uploadedAt: pending.createdAt },
    });
    return pending;
  });
}

export function startPendingMediaPost(id: string, attempt: number) {
  return enqueueJob(
    "publish-media-post",
    { id, attempt },
    `publish:${id}:${attempt}`,
  );
}

export async function publishMediaPost(
  id: string,
  attempt: number,
  signal: AbortSignal,
) {
  const prisma = getPrisma();
  while (true) {
    signal.throwIfAborted();
    const pending = await prisma.pendingMediaPost.findUnique({ where: { id } });
    if (
      !pending ||
      pending.publishedAt ||
      pending.dismissed ||
      pending.error ||
      pending.attempt !== attempt
    )
      return;
    const { ownerId, circleId, createdAt } = pending;
    const member = await prisma.membership.findUnique({
      where: { userId_circleId: { userId: ownerId, circleId } },
      select: { userId: true },
    });
    if (!member)
      throw new DomainError("You are no longer in this circle.", 403);
    const attachments = await prisma.mediaUpload.findMany({
      where: { pendingProofId: id, ownerId, circleId, claimed: false },
      select: { id: true, ready: true, mimeType: true, processingError: true },
    });
    if (attachments.length !== pending.mediaIds.length)
      throw new DomainError("One or more attachments are unavailable.", 409);
    const remaining = attachments.filter((file) => !file.ready);
    for (const file of remaining) {
      if (file.processingError) throw new DomainError(file.processingError);
      if (file.mimeType.startsWith("video/"))
        await startMediaProcessing(file.id);
      else await processImageMedia(file.id);
    }
    if (!remaining.length) {
      const post = mediaPostSchema.parse({
        kind: pending.kind,
        input: pending.input,
      });
      const reservation = { postId: id };
      switch (post.kind) {
        case "check-in":
          await setCheckIn(
            ownerId,
            circleId,
            moodTone(post.input.valence) === "unpleasant" ? "NAY" : "YAY",
            undefined,
            createdAt,
            post.input,
            reservation,
          );
          break;
        case "reply":
          await createSocialReply(ownerId, circleId, post.input, reservation);
          break;
        case "proof-review":
          await reviewProof(
            post.input.proofId,
            ownerId,
            circleId,
            post.input,
            new Date(),
            reservation,
          );
          break;
        case "post-review":
          await reviewPost(ownerId, circleId, post.input, reservation);
          break;
      }
      return;
    }
    await setTimeout(5000, undefined, { signal });
  }
}

export async function markMediaPostFailed(
  id: string,
  attempt: number,
  message: string,
) {
  await getPrisma().pendingMediaPost.updateMany({
    where: { id, attempt, publishedAt: null, dismissed: false },
    data: { error: message },
  });
}

export async function pendingMediaPostStatus(
  ownerId: string,
  circleId: string,
) {
  const prisma = getPrisma();
  const posts = await prisma.pendingMediaPost.findMany({
    where: { ownerId, circleId, dismissed: false },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      kind: true,
      error: true,
      publishedAt: true,
      mediaIds: true,
    },
  });
  const uploads = await prisma.mediaUpload.findMany({
    where: {
      ownerId,
      circleId,
      id: { in: posts.flatMap((post) => post.mediaIds) },
    },
    select: { id: true, ready: true, progress: true },
  });
  const progress = new Map(
    uploads.map((upload) => [upload.id, upload.ready ? 100 : upload.progress]),
  );
  return posts.map(({ id, kind, error, publishedAt, mediaIds }) => ({
    id,
    kind,
    error,
    published: Boolean(publishedAt),
    progress: Math.floor(
      mediaIds.reduce((sum, mediaId) => sum + (progress.get(mediaId) ?? 0), 0) /
        mediaIds.length,
    ),
  }));
}

export async function updatePendingMediaPost(
  id: string,
  ownerId: string,
  circleId: string,
  action: "dismiss" | "retry",
) {
  const pending = await serializable(async (tx) => {
    const post = await tx.pendingMediaPost.findFirst({
      where: { id, ownerId, circleId, dismissed: false },
    });
    if (!post) throw new DomainError("Post not found.", 404);
    if (action === "dismiss") {
      if (!post.publishedAt && !post.error)
        throw new DomainError(
          "Wait for processing to finish before removing this submission.",
          409,
        );
      await tx.pendingMediaPost.update({
        where: { id },
        data: { dismissed: true, input: {} },
      });
      await tx.mediaUpload.updateMany({
        where: { pendingProofId: id, claimed: false },
        data: { pendingProofId: null },
      });
      return null;
    }
    if (post.publishedAt || !post.error)
      throw new DomainError(
        "This post is already published or still processing.",
        409,
      );
    await tx.mediaUpload.updateMany({
      where: {
        pendingProofId: id,
        ready: false,
        processingError: { not: null },
      },
      data: {
        processingError: null,
        encodeAttempt: { increment: 1 },
        progress: 0,
      },
    });
    return tx.pendingMediaPost.update({
      where: { id },
      data: { error: null, attempt: { increment: 1 } },
    });
  });
  if (pending) await startPendingMediaPost(id, pending.attempt).catch(() => {});
}
