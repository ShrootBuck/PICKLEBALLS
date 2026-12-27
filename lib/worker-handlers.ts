import { setTimeout } from "node:timers/promises";
import { deliverBannerPush, recoverBannerPushes } from "@/lib/banner-push";
import { drainObjectDeletions } from "@/lib/deletion-storage";
import { DomainError } from "@/lib/errors";
import { startMediaProcessing, startPendingProof } from "@/lib/media-dispatch";
import {
  archiveVideoOriginal,
  processImageMedia,
  processMediaVariants,
  processVideoMedia,
} from "@/lib/media-processing";
import { maxVariantAttempts } from "@/lib/media-variants";
import { checkNativePushReceipts } from "@/lib/native-push";
import { deliverQueuedNotification } from "@/lib/notifications";
import {
  markMediaPostFailed,
  publishMediaPost,
  startPendingMediaPost,
} from "@/lib/pending-media-post";
import { getPrisma } from "@/lib/prisma";
import { enqueueJob, type JobPayloads } from "@/lib/queue";
import { pruneExpiredData } from "@/lib/retention";
import { readScreenTime } from "@/lib/screen-time-server";
import { sendStreakReminders } from "@/lib/streaks";
import { reconcileMissedTasks, submitProof } from "@/lib/tasks";

const queueVariants = (id: string) =>
  enqueueJob(
    "process-media",
    { id, attempt: -1, copies: true },
    `variants:${id}`,
    true,
  );

export const handlers = {
  // Drain jobs created before messaging was retired.
  "reply-as-zed": async (_data: JobPayloads["reply-as-zed"]) => {},
  "recover-zed-replies": async () => {},
  // Drain jobs queued before hourly task reconciliation took over all posts.
  "auto-approve-posts": async () => {},
  "banner-notification": async ({
    deliveryId,
  }: JobPayloads["banner-notification"]) => deliverBannerPush(deliveryId),
  "message-notification": async ({
    deliveryId,
  }: JobPayloads["message-notification"]) => ({ retired: true, deliveryId }),
  "native-push-receipts": async () => checkNativePushReceipts(),
  "recover-message-pushes": async () => recoverBannerPushes(),
  "read-screen-time": async (data: JobPayloads["read-screen-time"]) => {
    try {
      return {
        ok: true,
        reading: await readScreenTime(
          data.userId,
          data.circleId,
          data.mediaId,
          data.week,
          data.caption,
        ),
      };
    } catch (error) {
      if (error instanceof DomainError && error.status < 500)
        return { ok: false, message: error.message, status: error.status };
      throw new Error("Screen-time read unavailable");
    }
  },
  "process-media": async (
    { id, attempt, copies }: JobPayloads["process-media"],
    signal: AbortSignal,
  ) => {
    if (copies) return processMediaVariants(id, signal);
    const media = await getPrisma().mediaUpload.findUnique({ where: { id } });
    if (!media || media.encodeAttempt !== attempt) return;
    await processVideoMedia(id, signal);
    // The post is live at full quality. Its smaller copies join the queue.
    await queueVariants(id).catch(() => {});
    return { id };
  },
  "process-image": async ({ id }: JobPayloads["process-image"]) => {
    try {
      await processImageMedia(id);
    } catch (error) {
      // The web request waiting on this photo relays the reason to the member.
      if (!(error instanceof DomainError)) throw error;
      await getPrisma().mediaUpload.updateMany({
        where: { id, ready: false },
        data: { processingError: error.message },
      });
    }
  },
  "publish-media-proof": async (
    { id, attempt }: JobPayloads["publish-media-proof"],
    signal: AbortSignal,
  ) => {
    const prisma = getPrisma();
    // Waiting is asynchronous; the encoder has its own queue so a waiting post
    // cannot deadlock the video worker. A restart resumes from durable DB state.
    while (true) {
      signal.throwIfAborted();
      const pending = await prisma.pendingProof.findUnique({
        where: { id },
      });
      if (
        !pending ||
        pending.proofId ||
        pending.dismissed ||
        pending.attempt !== attempt
      )
        return;
      const member = await prisma.membership.findUnique({
        where: {
          userId_circleId: {
            userId: pending.ownerId,
            circleId: pending.circleId,
          },
        },
      });
      if (!member) throw new Error("Circle membership is no longer available.");
      let ready = true;
      for (const mediaId of pending.mediaIds) {
        const media = await prisma.mediaUpload.findUniqueOrThrow({
          where: { id: mediaId },
        });
        if (!media.ready) {
          if (media.processingError)
            throw new Error("Video processing failed.");
          await startMediaProcessing(mediaId);
          ready = false;
        }
      }
      if (ready) {
        const proof = await submitProof(
          pending.commitmentId,
          pending.ownerId,
          pending.circleId,
          pending.mediaIds,
          pending.note,
          pending.createdAt,
          pending.id,
        );
        return { proofId: proof.id };
      }
      await setTimeout(5000, undefined, { signal });
    }
  },
  "publish-media-post": async (
    { id, attempt }: JobPayloads["publish-media-post"],
    signal: AbortSignal,
  ) => {
    try {
      await publishMediaPost(id, attempt, signal);
    } catch (error) {
      if (!(error instanceof DomainError) || error.status >= 500) throw error;
      await markMediaPostFailed(id, attempt, error.message);
    }
  },
  notification: async ({ notificationId }: JobPayloads["notification"]) =>
    deliverQueuedNotification(notificationId),
  "reconcile-missed-tasks": async () => {
    const now = new Date();
    const circles = await getPrisma().circle.findMany({ select: { id: true } });
    let failed = 0;
    for (const circle of circles) {
      try {
        while ((await reconcileMissedTasks(circle.id, now)).hasMore) {
          /* drain all batches */
        }
      } catch {
        failed++;
      }
    }
    if (failed) throw new Error(`${failed} circles failed reconciliation`);
  },
  "prune-expired-data": async () => pruneExpiredData(),
  "streak-reminders": async () => sendStreakReminders(),
  "recover-media-posts": async () => {
    await drainObjectDeletions();
    const prisma = getPrisma();
    const pending = await prisma.pendingProof.findMany({
      where: {
        proofId: null,
        error: null,
        dismissed: false,
        createdAt: { lt: new Date(Date.now() - 60000) },
      },
      take: 100,
    });
    for (const item of pending) await startPendingProof(item.id);
    const pendingPosts = await prisma.pendingMediaPost.findMany({
      where: {
        publishedAt: null,
        error: null,
        dismissed: false,
        createdAt: { lt: new Date(Date.now() - 60_000) },
      },
      select: { id: true, attempt: true },
      orderBy: { createdAt: "asc" },
      take: 100,
    });
    for (const item of pendingPosts)
      await startPendingMediaPost(item.id, item.attempt);
    const cleanup = await prisma.mediaUpload.findMany({
      where: { ready: true, uploadId: { not: null } },
      select: { id: true },
      take: 100,
    });
    for (const media of cleanup) await archiveVideoOriginal(media.id);
    // Queue every upload still missing its smaller copies. Already queued
    // ones are skipped, so this only adds what is new or was interrupted.
    const unfinished = await prisma.mediaUpload.findMany({
      where: {
        ready: true,
        variantsAt: null,
        variantAttempts: { lt: maxVariantAttempts },
        NOT: { id: { startsWith: "f_" } },
      },
      select: { id: true },
      orderBy: { createdAt: "desc" },
    });
    if (unfinished.length)
      console.log(`${unfinished.length} uploads still need smaller copies`);
    for (const media of unfinished) await queueVariants(media.id);
  },
};

export async function markMediaFailed({
  id,
  attempt,
  copies,
}: JobPayloads["process-media"]) {
  // A failed background copy leaves the published upload as it is.
  if (copies) return;
  await getPrisma().mediaUpload.updateMany({
    where: { id, encodeAttempt: attempt, ready: false },
    data: {
      processingError:
        "Video processing failed. Retry, or choose another file if it keeps failing.",
    },
  });
}
export async function markProofFailed({
  id,
  attempt,
}: JobPayloads["publish-media-proof"]) {
  await getPrisma().pendingProof.updateMany({
    where: { id, attempt, proofId: null },
    data: { error: "Could not finish your post. Retry processing below." },
  });
}
