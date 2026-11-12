import "server-only";
import { setTimeout as delay } from "node:timers/promises";
import { DomainError } from "@/lib/errors";
import { processImageMedia } from "@/lib/media-processing";
import { getPrisma } from "@/lib/prisma";
import { enqueueJob, usesLocalWorker } from "@/lib/queue";

function requireWorker() {
  if (!usesLocalWorker())
    throw new DomainError(
      "Video processing is unavailable. Try again shortly.",
      503,
    );
}
export async function startMediaProcessing(id: string) {
  requireWorker();
  const media = await getPrisma().mediaUpload.findUniqueOrThrow({
    where: { id },
  });
  if (media.ready) return;
  return enqueueJob(
    "process-media",
    { id, attempt: media.encodeAttempt },
    `encode:${id}:${media.encodeAttempt}`,
  );
}
export async function startPendingProof(id: string) {
  requireWorker();
  const pending = await getPrisma().pendingProof.findUniqueOrThrow({
    where: { id },
  });
  if (pending.proofId) return;
  return enqueueJob(
    "publish-media-proof",
    { id, attempt: pending.attempt },
    `publish:${id}:${pending.attempt}`,
  );
}

const imageWaitMs = 20_000;

// Photos are decoded on the worker so a large one cannot exhaust the web
// server. The upload request still answers only once the photo is ready, so
// clients need no polling. If the worker does not pick the job up (it is
// restarting, mid-deploy, or not configured), this process does the work.
export async function finalizeImage(id: string) {
  const prisma = getPrisma();
  const state = () =>
    prisma.mediaUpload.findUnique({
      where: { id },
      select: { ready: true, processingError: true },
    });
  const queued =
    usesLocalWorker() &&
    (await enqueueJob("process-image", { id }, `image:${id}`).then(
      () => true,
      () => false,
    ));
  if (queued) {
    const deadline = Date.now() + imageWaitMs;
    while (Date.now() < deadline) {
      const media = await state();
      if (!media) throw new DomainError("Upload not found.", 404);
      if (media.ready) return;
      if (media.processingError) throw new DomainError(media.processingError);
      await delay(250);
    }
  }
  try {
    await processImageMedia(id);
  } catch (error) {
    // The worker may have published while this process was reading the upload.
    if (!(await state())?.ready) throw error;
  }
  if (!(await state())?.ready)
    throw new DomainError("Could not process that image. Try another file.");
}
