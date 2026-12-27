import "server-only";
import { DomainError } from "@/lib/errors";
import {
  enqueueJob,
  getQueue,
  type JobPayloads,
  usesLocalWorker,
} from "@/lib/queue";

export async function readScreenTimeInBackground(
  userId: string,
  circleId: string,
  mediaId: string,
  week: string,
  caption?: string,
) {
  if (!usesLocalWorker())
    throw new DomainError(
      "The screenshot reader is unavailable. Try again shortly.",
      503,
    );
  const handle = await enqueueJob("read-screen-time", {
    userId,
    circleId,
    mediaId,
    week,
    caption,
  });
  return { runId: handle.id };
}

export async function screenTimeReadStatus(
  runId: string,
  userId: string,
  circleId: string,
) {
  if (!usesLocalWorker())
    throw new DomainError("That screenshot read is unavailable.", 404);
  const { localReadStatus } = await import("@/lib/worker-status");
  const run = /^[0-9a-f-]{36}$/i.test(runId)
    ? await (await getQueue()).getJobById<JobPayloads["read-screen-time"]>(
        "read-screen-time",
        runId,
      )
    : null;
  return localReadStatus(run, userId, circleId);
}
