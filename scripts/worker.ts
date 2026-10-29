import { createServer } from "node:http";
import { analyticsContext, setAnalyticsTrace } from "@/lib/analytics/context";
import { initializeLogs, shutdownLogs, writeLog } from "@/lib/analytics/logs";
import {
  captureServerEvent,
  captureServerException,
  getPostHogServer,
  shutdownAnalytics,
} from "@/lib/analytics/server";
import { registerDeploymentVerification } from "@/lib/deployment-verification-worker";
import { getPrisma } from "@/lib/prisma";
import { createQueueClient, type JobName, type JobPayloads } from "@/lib/queue";
import { checkReadiness } from "@/lib/readiness";
import { releaseCommit } from "@/lib/release-id";
import {
  handlers,
  markMediaFailed,
  markProofFailed,
} from "@/lib/worker-handlers";

initializeLogs("pickleballs-worker");
const boss = await createQueueClient(true);
const shutdown = new AbortController();
let ready = false;
const health = createServer(async (_req, res) => {
  try {
    if (!ready) throw new Error("Not ready");
    await checkReadiness();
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

async function register<N extends JobName>(name: N, concurrency = 1) {
  await boss.work<JobPayloads[N]>(
    name,
    {
      batchSize: 1,
      includeMetadata: true,
      localConcurrency: concurrency,
      localGroupConcurrency: concurrency,
      pollingIntervalSeconds: 2,
    },
    async ([job]) => {
      const signal = AbortSignal.any([job.signal, shutdown.signal]);
      const handler = handlers[name] as (
        data: JobPayloads[N],
        signal: AbortSignal,
      ) => Promise<unknown>;
      const data = job.data as { userId?: string; circleId?: string };
      return analyticsContext.run(
        {
          userId: data.userId,
          circleId: data.circleId,
          requestId: job.id,
          route: `job:${name}`,
        },
        async () => {
          const started = performance.now();
          let span:
            | ReturnType<
                NonNullable<ReturnType<typeof getPostHogServer>>["startSpan"]
              >
            | undefined;
          let succeeded = false;
          try {
            span = getPostHogServer()?.startSpan(`job:${name}`, {
              kind: "consumer",
              attributes: { "job.type": name, "job.id": job.id },
            });
            setAnalyticsTrace(span?.traceparent());
          } catch {
            /* Tracing cannot prevent a job from running. */
          }
          try {
            const result = await handler(job.data, signal);
            succeeded = true;
            const properties = {
              job: name,
              duration_ms: Math.round(performance.now() - started),
            };
            captureServerEvent("background_job_completed", properties);
            writeLog("info", "Background job completed", properties);
            return result;
          } catch (error) {
            captureServerEvent("background_job_failed", {
              job: name,
              duration_ms: Math.round(performance.now() - started),
            });
            captureServerException(error, { job: name });
            writeLog("error", "Background job failed", { job: name, error });
            throw error;
          } finally {
            try {
              if (data.userId)
                span?.setAttribute("posthogDistinctId", data.userId);
              span?.setStatus(succeeded ? "ok" : "error");
              span?.end();
            } catch {
              /* Preserve the job result if telemetry fails. */
            }
          }
        },
      );
    },
  );
}
await register("process-media");
await register("read-screen-time");
await register("publish-media-proof", 5);
await register("notification", 3);
await register("message-notification", 3);
await register("support-notification", 3);
await register("banner-notification", 3);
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
if (process.env.WORKER_SCHEDULES_ENABLED === "true") {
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
    await Promise.allSettled([shutdownAnalytics(), shutdownLogs()]);
    await getPrisma().$disconnect();
    process.exit(0);
  });
await registerDeploymentVerification(boss, shutdown.signal);
