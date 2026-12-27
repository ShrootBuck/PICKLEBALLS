import { createHash, randomUUID } from "node:crypto";
import { PgBoss, type Queue } from "pg-boss";

// The worker container (or `bun run dev:worker`) consumes these queues. Without
// it, pushes are sent inline and features that need a worker report unavailable.
export const usesLocalWorker = () =>
  process.env.BACKGROUND_BACKEND === "postgres";

export type JobPayloads = {
  "reply-as-zed": { messageId: string };
  "recover-zed-replies": Record<string, never>;
  "read-screen-time": {
    userId: string;
    circleId: string;
    mediaId: string;
    week: string;
    caption?: string;
  };
  // One queue, served one job at a time in the order queued. `copies` jobs make
  // the smaller copies of an already published upload; the rest encode a new video.
  "process-media": { id: string; attempt: number; copies?: boolean };
  "process-image": { id: string };
  "publish-media-proof": { id: string; attempt: number };
  "publish-media-post": { id: string; attempt: number };
  notification: { notificationId: string };
  "message-notification": { deliveryId: string };
  "banner-notification": { deliveryId: string };
  "native-push-receipts": Record<string, never>;
  "recover-message-pushes": Record<string, never>;
  "auto-approve-posts": Record<string, never>;
  "reconcile-missed-tasks": Record<string, never>;
  "prune-expired-data": Record<string, never>;
  "recover-media-posts": Record<string, never>;
  "streak-reminders": Record<string, never>;
};
export type JobName = keyof JobPayloads;
export const queues: Record<JobName, Omit<Queue, "name">> = {
  "reply-as-zed": { policy: "exclusive", expireInSeconds: 180 },
  "recover-zed-replies": { policy: "exclusive", expireInSeconds: 120 },
  "read-screen-time": { policy: "exclusive", expireInSeconds: 300 },
  "process-media": {
    policy: "exclusive",
    expireInSeconds: 86400,
    deadLetter: "media-failures",
  },
  // A member is waiting on this request, so do not retry behind their back.
  "process-image": { policy: "exclusive", expireInSeconds: 600, retryLimit: 0 },
  "publish-media-proof": {
    policy: "exclusive",
    expireInSeconds: 86400,
    deadLetter: "proof-failures",
  },
  "publish-media-post": {
    policy: "exclusive",
    expireInSeconds: 86400,
    deadLetter: "media-post-failures",
  },
  notification: { policy: "exclusive", expireInSeconds: 120 },
  "message-notification": {
    policy: "exclusive",
    expireInSeconds: 120,
    retryLimit: 0,
  },
  "native-push-receipts": { policy: "exclusive", expireInSeconds: 120 },
  "recover-message-pushes": { policy: "exclusive", expireInSeconds: 120 },
  "banner-notification": {
    policy: "exclusive",
    expireInSeconds: 120,
    retryLimit: 0,
  },
  "auto-approve-posts": { policy: "exclusive", expireInSeconds: 3600 },
  "reconcile-missed-tasks": { policy: "exclusive", expireInSeconds: 3600 },
  "prune-expired-data": { policy: "exclusive", expireInSeconds: 600 },
  "recover-media-posts": { policy: "exclusive", expireInSeconds: 300 },
  "streak-reminders": { policy: "exclusive", expireInSeconds: 600 },
};

export function jobIdForKey(name: string, key: string) {
  const bytes = createHash("sha256")
    .update(`${name}:${key}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function createQueueClient(worker = false) {
  if (!usesLocalWorker() || !process.env.DATABASE_URL)
    throw new Error(
      "Local worker requires BACKGROUND_BACKEND=postgres and DATABASE_URL.",
    );
  const boss = new PgBoss({
    connectionString: process.env.DATABASE_URL,
    schema: "pgboss",
    max: worker ? 5 : 2,
    migrate: worker,
    supervise: worker,
    schedule: worker,
    connectionTimeoutMillis: 10000,
  });
  // Avoid logging connection strings, payloads, or provider error bodies.
  boss.on("error", () =>
    console.error("Background queue connection or maintenance failed"),
  );
  try {
    await boss.start();
    if (worker) {
      for (const name of [
        "media-failures",
        "proof-failures",
        "media-post-failures",
      ])
        await boss.createQueue(name, {
          retryLimit: 10,
          retryDelay: 30,
          heartbeatSeconds: 60,
        });
      for (const [name, config] of Object.entries(queues)) {
        const options = {
          retryLimit: 2,
          retryDelay: 10,
          retryBackoff: true,
          heartbeatSeconds: 60,
          deleteAfterSeconds: 7 * 86400,
          ...config,
        };
        await boss.createQueue(name, options);
        const { policy: _policy, ...mutableOptions } = options;
        await boss.updateQueue(name, mutableOptions);
      }
    }
    return boss;
  } catch (error) {
    await boss.stop().catch(() => {});
    throw error;
  }
}

let producer: Promise<PgBoss> | undefined;
export function getQueue() {
  producer ??= createQueueClient().catch((error) => {
    producer = undefined;
    throw error;
  });
  return producer;
}

// A key makes the job run once ever. With `repeatable`, the key only prevents a
// second copy while one is queued or running, so finished work can be re-queued.
export async function enqueueJob<N extends JobName>(
  name: N,
  data: JobPayloads[N],
  key?: string,
  repeatable = false,
) {
  const boss = await getQueue();
  const id = key && !repeatable ? jobIdForKey(name, key) : randomUUID();
  await boss.send(name, data, {
    id,
    singletonKey: key ?? id,
    group: { id: name },
  });
  return { id };
}
