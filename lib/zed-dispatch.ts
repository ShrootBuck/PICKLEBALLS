import "server-only";
import { tasks } from "@trigger.dev/sdk";
import { getPrisma } from "@/lib/prisma";
import { enqueueJob, usesLocalWorker, workerAvailable } from "@/lib/queue";

export const zedAvailable = () =>
  Boolean(process.env.OPENROUTER_API_KEY) && workerAvailable();

// Committed requests survive queue outages, web restarts, and rolling deployments.
export async function dispatchZedReplies(messageId?: string) {
  if (!workerAvailable()) return;
  const pending = await getPrisma().zedReply.findMany({
    where: {
      messageId,
      status: { in: ["PENDING", "RUNNING"] },
      nextAttemptAt: { lte: new Date() },
    },
    orderBy: [{ nextAttemptAt: "asc" }, { messageId: "asc" }],
    take: 100,
    select: { messageId: true, attempts: true },
  });
  const results = await Promise.allSettled(
    pending.map((request) => {
      const key = `zed:${request.messageId}:${request.attempts}:${Math.floor(Date.now() / 60_000)}`;
      const payload = { messageId: request.messageId };
      return usesLocalWorker()
        ? enqueueJob("reply-as-zed", payload, key)
        : tasks.trigger("reply-as-zed", payload, { idempotencyKey: key });
    }),
  );
  if (results.some((result) => result.status === "rejected"))
    console.warn("Zed request saved; dispatch will retry");
}
