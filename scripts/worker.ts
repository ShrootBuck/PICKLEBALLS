import { createServer } from "node:http";

import { registerDeploymentVerification } from "@/lib/deployment-verification-worker";
import { markMediaPostFailed } from "@/lib/pending-media-post";
import { getPrisma } from "@/lib/prisma";
import { createQueueClient, type JobName, type JobPayloads } from "@/lib/queue";
import { checkHealth } from "@/lib/readiness";
import { releaseCommit } from "@/lib/release-id";
import {
  handlers,
  markMediaFailed,
  markProofFailed,
} from "@/lib/worker-handlers";

const boss = await createQueueClient(true);
const shutdown = new AbortController();
let ready = false;
const health = createServer(async (_req, res) => {
  try {
    if (!ready) throw new Error("Not ready");
    await checkHealth();
    res
      .writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      .end(
        JSON.stringify({
          status: "ok",
          deployment: releaseCommit,
        }),
      );
  } catch {
    res.writeHead(503).end("unavailable");
  }
}).listen(3001, "0.0.0.0");

async function register<N extends JobName>(
  name: N,
  concurrency = 1,
  pollingIntervalSeconds = 2,
) {
  await boss.work<JobPayloads[N]>(
    name,
    {
      batchSize: 1,
      includeMetadata: true,
      localConcurrency: concurrency,
      localGroupConcurrency: concurrency,
      pollingIntervalSeconds,
    },
    async ([job]) => {
      const signal = AbortSignal.any([job.signal, shutdown.signal]);
      const handler = handlers[name] as (
        data: JobPayloads[N],
        signal: AbortSignal,
      ) => Promise<unknown>;
      try {
        return await handler(job.data, signal);
      } catch (error) {
        console.error("Background job failed", {
          job: name,
          id: job.id,
          error,
        });
        throw error;
      }
    },
  );
}
// Video encodes and background copies share this queue: one job at a time, in
// the order queued.
await register("process-media");
// Jobs an earlier release queued separately are re-queued by the sweep.
await boss.deleteQueue("media-variants").catch(() => {});
// A member's request is waiting on each photo, so pick them up quickly.
await register("process-image", 1, 0.5);
await register("read-screen-time");
await register("reply-as-zed", 2);
await register("recover-zed-replies");
await register("publish-media-proof", 5);
await register("publish-media-post", 3);
await register("notification", 3);
await register("message-notification", 3);
await register("banner-notification", 3);
await register("native-push-receipts");
await register("recover-message-pushes");
await register("reconcile-missed-tasks");
await register("auto-approve-posts");
await register("prune-expired-data");
await register("recover-media-posts");
await register("streak-reminders");
// Dead-letter handlers also catch terminal failures caused by killed containers
// or expired leases, which an in-process catch block cannot observe.
await boss.work<JobPayloads["process-media"]>("media-failures", async ([job]) =>
  markMediaFailed(job.data),
);
await boss.work<JobPayloads["publish-media-proof"]>(
  "proof-failures",
  async ([job]) => markProofFailed(job.data),
);
await boss.work<JobPayloads["publish-media-post"]>(
  "media-post-failures",
  async ([job]) =>
    markMediaPostFailed(
      job.data.id,
      job.data.attempt,
      "Could not finish your post. Retry processing below.",
    ),
);
if (process.env.WORKER_SCHEDULES_ENABLED === "true") {
  await boss.schedule(
    "recover-zed-replies",
    "* * * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "recover-zed-replies" },
      missed: "once",
    },
  );
  await boss.schedule(
    "auto-approve-posts",
    "0 * * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "auto-approve-posts" },
      missed: "once",
    },
  );
  await boss.schedule(
    "native-push-receipts",
    "*/5 * * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "native-push-receipts" },
      missed: "once",
    },
  );
  await boss.schedule(
    "recover-message-pushes",
    "* * * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "recover-message-pushes" },
      missed: "once",
    },
  );
  await boss.schedule(
    "reconcile-missed-tasks",
    "0 * * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "reconcile-missed-tasks" },
      missed: "once",
    },
  );
  await boss.schedule(
    "prune-expired-data",
    "30 10 * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "prune-expired-data" },
      missed: "once",
    },
  );
  await boss.schedule(
    "recover-media-posts",
    "*/5 * * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "recover-media-posts" },
      missed: "once",
    },
  );
  await boss.schedule(
    "streak-reminders",
    "2,17,32,47 * * * *",
    {},
    {
      tz: "UTC",
      singletonKey: "schedule",
      group: { id: "streak-reminders" },
      missed: "once",
    },
  );
} else {
  for (const name of [
    "reconcile-missed-tasks",
    "auto-approve-posts",
    "prune-expired-data",
    "recover-media-posts",
    "streak-reminders",
    "recover-message-pushes",
    "recover-zed-replies",
  ])
    await boss.unschedule(name);
}
ready = true;
console.log(
  "Local worker ready; video concurrency=1; schedules=" +
    (process.env.WORKER_SCHEDULES_ENABLED === "true"),
);
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, async () => {
    ready = false;
    shutdown.abort();
    health.close();
    await boss.stop({ graceful: true, timeout: 25000 });
    await getPrisma().$disconnect();
    process.exit(0);
  });
await registerDeploymentVerification(boss, shutdown.signal);
