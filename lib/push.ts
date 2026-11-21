import "server-only";

import * as webpush from "web-push";
import { sendNativePush } from "@/lib/native-push";
import { getPrisma } from "@/lib/prisma";
import { isPushEndpoint } from "@/lib/push-endpoint";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag?: string;
  notificationId?: string;
};

let vapidConfigured = false;

function ensureVapid() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT ?? "mailto:hello@pickle-balls.com";
  if (!publicKey || !privateKey) {
    throw new Error("Push not configured. Missing VAPID keys.");
  }
  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return { publicKey };
}

export function getVapidPublicKey() {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null;
}

function isGoneError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const statusCode = (error as { statusCode?: unknown }).statusCode;
  return statusCode === 404 || statusCode === 410;
}

async function sendWebPush(
  userId: string,
  payload: PushPayload,
  retryFailures = false,
) {
  const prisma = getPrisma();
  const subs = await prisma.pushSubscription.findMany({
    where: { userId },
    select: { endpoint: true, p256dh: true, auth: true },
  });
  if (subs.length === 0) return { sent: 0, removed: 0 };
  ensureVapid();
  const body = JSON.stringify(payload);
  let sent = 0;
  const stale: string[] = [];
  let failed = 0;
  await Promise.all(
    subs.map(async (sub) => {
      if (!isPushEndpoint(sub.endpoint)) return;
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          body,
          { TTL: 60 * 60 * 24 * 7, urgency: "normal", timeout: 10_000 },
        );
        sent += 1;
      } catch (error) {
        if (isGoneError(error)) {
          stale.push(sub.endpoint);
        } else {
          failed += 1;
          console.warn("Push delivery failed", { userId });
        }
      }
    }),
  );
  let removed = 0;
  if (stale.length > 0) {
    const result = await prisma.pushSubscription.deleteMany({
      where: { userId, endpoint: { in: stale } },
    });
    removed = result.count;
  }
  if (retryFailures && failed)
    throw new Error(`${failed} push deliveries failed`);
  return { sent, removed };
}

export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
  retryFailures = false,
) {
  // Run both transports even when one provider is unavailable.
  const [web, native] = await Promise.allSettled([
    sendWebPush(userId, payload, retryFailures),
    sendNativePush(userId, payload),
  ]);
  if (web.status === "rejected") throw web.reason;
  if (native.status === "rejected") throw native.reason;
  if (retryFailures && native.value.failed)
    throw new Error("Native push delivery failed.");
  return {
    sent: web.value.sent + native.value.sent,
    removed: web.value.removed + native.value.removed,
  };
}
