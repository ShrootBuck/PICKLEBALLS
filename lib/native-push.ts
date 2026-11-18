import "server-only";
import { z } from "zod";
import { getPrisma } from "@/lib/prisma";
import type { PushPayload } from "@/lib/push";

const status = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), id: z.string().optional() }),
  z.object({
    status: z.literal("error"),
    details: z.object({ error: z.string().optional() }).optional(),
  }),
]);
const ticketsSchema = z.object({ data: z.array(status) });
const receiptsSchema = z.object({ data: z.record(z.string(), status) });
const minute = 60000;
const receiptDelay = 15 * minute;

async function expoRequest(
  path: "send" | "getReceipts",
  data: unknown,
): Promise<unknown> {
  const accessToken = process.env.EXPO_PUSH_ACCESS_TOKEN;
  const res = await fetch(`https://exp.host/--/api/v2/push/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw new Error(`Expo push ${path} failed (HTTP ${res.status}).`);
  return res.json();
}

export async function sendNativePush(userId: string, payload: PushPayload) {
  const db = getPrisma();
  const devices = await db.nativePushDevice.findMany({
    where: { session: { userId, expiresAt: { gt: new Date() } } },
    select: { token: true, installationHash: true, updatedAt: true },
  });
  let sent = 0,
    failed = 0,
    removed = 0;
  for (let i = 0; i < devices.length; i += 100) {
    const batch = devices.slice(i, i + 100);
    const messages = batch.map(({ token }) => ({
      to: token,
      title: payload.title,
      body: payload.body,
      sound: "default",
      channelId: "activity",
      ttl: 24 * 3600,
      data: {
        url: payload.url,
        notificationId: payload.notificationId,
        recipientId: userId,
      },
    }));
    const tickets = ticketsSchema.parse(
      await expoRequest("send", messages),
    ).data;
    if (tickets.length !== batch.length)
      throw new Error("Expo returned an unexpected ticket count.");
    const pending = [];
    for (const [index, ticket] of tickets.entries()) {
      const device = batch[index];
      if (ticket.status === "ok" && ticket.id) {
        pending.push({
          ticketId: ticket.id,
          installationHash: device.installationHash,
          registeredAt: device.updatedAt,
          checkAfter: new Date(Date.now() + receiptDelay),
        });
        sent++;
      } else if (
        ticket.status === "error" &&
        ticket.details?.error === "DeviceNotRegistered"
      ) {
        const result = await db.nativePushDevice.deleteMany({
          where: {
            installationHash: device.installationHash,
            updatedAt: device.updatedAt,
          },
        });
        removed += result.count;
      } else {
        failed++;
      }
    }
    // The device can be unregistered while Expo is accepting the send.
    // INSERT via a guarded SELECT avoids reviving an invalid registration.
    if (pending.length) {
      await db.$transaction(
        pending.map(
          (row) => db.$executeRaw`
        INSERT INTO "NativePushReceipt" ("ticketId","installationHash","registeredAt","checkAfter")
        SELECT ${row.ticketId}, "installationHash", "updatedAt", ${row.checkAfter}
        FROM "NativePushDevice" WHERE "installationHash" = ${row.installationHash}
          AND "updatedAt" = ${row.registeredAt}
        ON CONFLICT ("ticketId") DO NOTHING
      `,
        ),
      );
    }
  }
  if (failed) console.warn("Expo rejected push tickets", { failed });
  return { sent, failed, removed };
}

export async function checkNativePushReceipts(now = new Date()) {
  const db = getPrisma();
  const rows = await db.nativePushReceipt.findMany({
    where: { checkAfter: { lte: now } },
    orderBy: { checkAfter: "asc" },
    take: 1000,
  });
  if (!rows.length) return;
  const receipts = receiptsSchema.parse(
    await expoRequest("getReceipts", { ids: rows.map((row) => row.ticketId) }),
  ).data;
  const done: string[] = [],
    retry: string[] = [];
  for (const row of rows) {
    const receipt = receipts[row.ticketId];
    if (!receipt && now.getTime() - row.createdAt.getTime() < 24 * 3600000) {
      retry.push(row.ticketId);
      continue;
    }
    if (
      receipt?.status === "error" &&
      receipt.details?.error === "DeviceNotRegistered"
    ) {
      await db.nativePushDevice.deleteMany({
        where: {
          installationHash: row.installationHash,
          updatedAt: row.registeredAt,
        },
      });
    } else if (!receipt || receipt.status === "error") {
      console.warn("Native push delivery was not confirmed", {
        reason: receipt?.details?.error ?? "missing receipt",
      });
    }
    done.push(row.ticketId);
  }
  await db.$transaction([
    db.nativePushReceipt.deleteMany({ where: { ticketId: { in: done } } }),
    db.nativePushReceipt.updateMany({
      where: { ticketId: { in: retry } },
      data: { checkAfter: new Date(now.getTime() + receiptDelay) },
    }),
  ]);
}
