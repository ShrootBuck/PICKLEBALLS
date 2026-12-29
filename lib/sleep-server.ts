import "server-only";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "./errors";
import { blockedUserIds } from "./moderation";
import { isReviewMember, requirePersonalAccount } from "./review-peer";
import { type SleepBoard, type Stage, stages } from "./sleep";
import { completedSleepCutoff, sleepNights } from "./sleep-nights";
import {
  dateKey,
  normalizeTimeZone,
  parseDateKey,
  requireDateKey,
  shiftDateKey,
} from "./time";
import { serializable } from "./transaction";

type Tx = Prisma.TransactionClient;
function publisher(userId: string) {
  return Boolean(
    userId &&
      process.env.SLEEP_PUBLISHER_USER_ID === userId &&
      (process.env.SLEEP_EXPORT_TOKEN?.length ?? 0) >= 32 &&
      !isReviewMember(userId),
  );
}
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const uuid = z.string().uuid();
const nonEmpty = z.string().min(1).max(100);
const setting = z
  .object({
    viewerId: nonEmpty,
    audience: z.enum(["website", "circle"]),
    circleId: nonEmpty.optional(),
    action: z.enum(["enable", "disable", "reconnect"]),
    connectionId: uuid.optional(),
    consent: z.literal("sleep-v1").optional(),
  })
  .strict();
export async function setSleepSharing(
  userId: string,
  sessionId: string,
  input: unknown,
) {
  requirePersonalAccount(userId);
  const parsed = setting.safeParse(input);
  if (!parsed.success) throw new DomainError("Invalid sleep preference.");
  const { audience, circleId, action, viewerId, connectionId, consent } =
    parsed.data;
  const site = audience === "website";
  if (
    viewerId !== userId ||
    (site && ((action !== "disable" && !publisher(userId)) || circleId)) ||
    (!site && !circleId)
  )
    throw new DomainError("This destination is unavailable.", 403);
  if (action !== "disable" && consent !== "sleep-v1")
    throw new DomainError("Review what you’re sharing first.");
  return serializable(async (tx) => {
    const membership = {
      userId_circleId: { userId, circleId: circleId ?? "" },
    };
    if (
      !site &&
      !(await tx.membership.findUnique({
        where: membership,
        select: { userId: true },
      }))
    )
      throw new DomainError("You’re no longer in this circle.", 403);
    const previous = await tx.sleepSync.findUnique({
      where: { userId },
      select: {
        sessionId: true,
        connectionId: true,
        publishing: true,
        shares: { select: { circleId: true } },
      },
    });
    const hasShare = previous?.shares.some((s) => s.circleId === circleId);
    if (site && !publisher(userId) && !previous?.publishing)
      throw new DomainError("This destination is unavailable.", 403);
    if (action === "disable") {
      if (!previous) return { active: false };
      if (site) {
        if (!previous.shares.length)
          await tx.sleepSync.delete({ where: { userId } });
        else
          await tx.sleepSync.update({
            where: { userId },
            data: { publishing: false },
          });
      } else {
        // The last audience is cleaned up by the same trigger used on leave.
        await tx.sleepShare.deleteMany({ where: { userId, circleId } });
      }
      await tx.$executeRaw`SELECT pb_realtime_invalidate('user',${userId},ARRAY['sleep'])`;
      return {
        active: !!(await tx.sleepSync.findUnique({
          where: { userId },
          select: { userId: true },
        })),
      };
    }
    if (action === "reconnect" && !(site ? previous?.publishing : hasShare))
      throw new DomainError("Enable sharing first.", 409);
    const session = await tx.session.findFirst({
      where: { id: sessionId, userId, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (!session) throw new DomainError("Sign in again.", 401);
    let grant: { token: string; connectionId: string } | undefined;
    if (
      !previous ||
      previous.sessionId !== sessionId ||
      previous.connectionId !== connectionId ||
      action === "reconnect"
    ) {
      const token = randomBytes(32).toString("hex");
      const device = {
        sessionId,
        connectionId: randomUUID(),
        tokenHash: hash(token),
        importing: true,
        batch: 0,
      };
      grant = { token, connectionId: device.connectionId };
      await tx.sleepSync.upsert({
        where: { userId },
        create: { userId, ...device },
        update: device,
      });
    }
    if (site)
      await tx.sleepSync.update({
        where: { userId },
        data: { publishing: true },
      });
    else if (!hasShare)
      await tx.sleepShare.create({ data: membership.userId_circleId });
    await tx.$executeRaw`SELECT pb_realtime_invalidate('user',${userId},ARRAY['sleep'])`;
    return { active: true, grant };
  });
}

const instant = z.number().int().nonnegative().max(8640000000000000);
const page = z
  .object({
    batch: z.number().int().positive().max(2147483647),
    done: z.boolean(),
    samples: z
      .array(
        z
          .object({
            id: uuid,
            start: instant,
            end: instant,
            stage: z.enum(stages),
            timeZone: z.string().max(100),
          })
          .strict(),
      )
      .max(1000),
    deleted: z.array(uuid).max(1000),
  })
  .strict();
export function parseSleepBatch(input: unknown) {
  const parsed = page.safeParse(input);
  if (!parsed.success) throw new DomainError("Invalid sleep batch.");
  const zones = new Set<string>();
  const ids = new Set<string>();
  for (const s of parsed.data.samples) {
    if (
      s.start >= s.end ||
      s.end - s.start > 48 * 3600_000 ||
      s.end > Date.now() + 300000 ||
      ids.has(s.id.toLowerCase())
    )
      throw new DomainError("Invalid sleep interval.");
    ids.add(s.id.toLowerCase());
    if (!zones.has(s.timeZone) && !normalizeTimeZone(s.timeZone))
      throw new DomainError("Invalid time zone.");
    zones.add(s.timeZone);
  }
  return parsed.data;
}

export async function syncSleep(token: string, input: unknown) {
  if (!/^[a-f0-9]{64}$/.test(token))
    throw new DomainError("Invalid connection.", 401);
  const tokenHash = hash(token);
  return serializable(
    async (tx) => {
      const sync = await tx.sleepSync.findUnique({
        where: { tokenHash },
        include: {
          session: { select: { userId: true, expiresAt: true } },
          shares: { select: { circleId: true } },
        },
      });
      if (
        !sync ||
        sync.session?.userId !== sync.userId ||
        sync.session.expiresAt <= new Date() ||
        (!sync.shares.length && !(sync.publishing && publisher(sync.userId)))
      )
        throw new DomainError("Reconnect Apple Health.", 401);
      const { samples, deleted, batch, done } = parseSleepBatch(input);
      const { userId, connectionId } = sync;
      // Repeat the last page after an interrupted response. The device persists
      // its HealthKit anchor only after this transaction succeeds.
      if (batch < sync.batch || batch > sync.batch + 1)
        throw new DomainError("Out of order sleep update.", 409);
      if (samples.length) {
        const rows = samples.map((s) => ({
          id: s.id,
          start: new Date(s.start),
          end: new Date(s.end),
          stage: s.stage,
          zone: s.timeZone,
        }));
        await tx.$executeRaw`
        INSERT INTO "SleepSample" ("userId","sampleId","start","end",stage,"timeZone","importId")
        SELECT ${userId}, id, "start", "end", stage, zone, ${connectionId}
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
          AS s(id uuid,"start" timestamptz,"end" timestamptz,stage text,zone text)
        ON CONFLICT ("userId","sampleId") DO UPDATE SET
          "start"=EXCLUDED."start","end"=EXCLUDED."end",stage=EXCLUDED.stage,
          "timeZone"=EXCLUDED."timeZone","importId"=EXCLUDED."importId"`;
      }
      if (deleted.length)
        await tx.sleepSample.deleteMany({
          where: { userId, sampleId: { in: deleted } },
        });
      // Reconnecting replays the source. Don't prune old samples midway through a backfill.
      if (sync.importing && done)
        await tx.sleepSample.deleteMany({
          where: { userId, importId: { not: connectionId } },
        });
      await tx.sleepSync.update({
        where: { userId, tokenHash },
        data: {
          batch,
          importing: sync.importing && !done,
          ...(done ? { syncedAt: new Date() } : {}),
        },
      });
      if (done) {
        for (const { circleId } of sync.shares)
          await tx.$executeRaw`SELECT pb_realtime_invalidate('circle',${circleId},ARRAY['sleep'])`;
        await tx.$executeRaw`SELECT pb_realtime_invalidate('user',${userId},ARRAY['sleep'])`;
      }
      return { batch };
    },
    { timeout: 15000 },
  );
}

function dayFor(requested: string | null, today: string) {
  if (!requested) return today;
  if (
    !parseDateKey(requested) ||
    requested < "1970-01-01" ||
    requested > shiftDateKey(today, 1)
  )
    throw new DomainError("Invalid sleep date.");
  return requested;
}
async function nights(
  tx: Tx,
  userId: string,
  day: string,
  count: number,
  cutoff = Infinity,
) {
  const first = shiftDateKey(day, 1 - count);
  // Include overnight records on both sides before grouping by local wake date.
  const rows = await tx.sleepSample.findMany({
    where: {
      userId,
      end: {
        gte: requireDateKey(shiftDateKey(first, -2)),
        lt: requireDateKey(shiftDateKey(day, 3)),
      },
    },
    select: { start: true, end: true, timeZone: true, stage: true },
    orderBy: { end: "asc" },
  });
  return sleepNights(
    rows.map((row) => ({
      start: row.start.getTime(),
      end: row.end.getTime(),
      stage: row.stage as Stage,
      timeZone: row.timeZone,
    })),
    cutoff,
  ).filter((n) => n.day >= first && n.day <= day);
}
export async function sleepBoard(
  viewerId: string,
  circleId: string | null,
  requested: string | null,
  selected: string | null,
): Promise<SleepBoard> {
  return serializable(async (tx) => {
    const own = await tx.sleepSync.findUnique({
      where: { userId: viewerId },
      select: {
        publishing: true,
        importing: true,
        syncedAt: true,
        connectionId: true,
        session: { select: { expiresAt: true } },
      },
    });
    const membership = circleId
      ? await tx.membership.findUnique({
          where: { userId_circleId: { userId: viewerId, circleId } },
          select: { circle: { select: { timeZone: true, name: true } } },
        })
      : null;
    if (circleId && !membership)
      throw new DomainError("Circle unavailable.", 403);
    const today = dateKey(membership?.circle.timeZone ?? "America/Phoenix");
    const day = dayFor(requested, today);
    const blocked = await blockedUserIds(viewerId, tx);
    const shares = circleId
      ? await tx.sleepShare.findMany({
          where: { circleId, userId: { notIn: blocked } },
          select: {
            membership: {
              select: {
                user: {
                  select: { id: true, name: true, image: true, initials: true },
                },
              },
            },
          },
          orderBy: { membership: { user: { name: "asc" } } },
        })
      : [];
    const sharing = shares.some((s) => s.membership.user.id === viewerId);
    const target = shares.some((s) => s.membership.user.id === selected)
      ? selected
      : sharing
        ? viewerId
        : shares[0]?.membership.user.id;
    const members = await Promise.all(
      shares.map(async ({ membership: { user } }) => ({
        ...user,
        nights: await nights(tx, user.id, day, target === user.id ? 30 : 1),
      })),
    );
    return {
      viewerId,
      day,
      today,
      circleId: circleId ?? "",
      circleName: membership?.circle.name ?? "",
      members,
      sharing,
      // An owner can always revoke an earlier grant during key rotation.
      publisher: publisher(viewerId) || !!own?.publishing,
      publishing: !!own?.publishing,
      connected: !!own?.session && own.session.expiresAt > new Date(),
      connectionId: own?.connectionId ?? null,
      importing: !!own?.importing,
      syncedAt: own?.syncedAt?.toISOString() ?? null,
      demo: isReviewMember(viewerId),
    };
  });
}

// The website never supplies a user ID, circle, email or device token.
export async function publishedSleep(token: string, requested: string | null) {
  const key = process.env.SLEEP_EXPORT_TOKEN;
  const userId = process.env.SLEEP_PUBLISHER_USER_ID;
  if (
    !key ||
    key.length < 32 ||
    !token ||
    !timingSafeEqual(Buffer.from(hash(key)), Buffer.from(hash(token))) ||
    !userId ||
    !publisher(userId)
  )
    throw new DomainError("Unavailable.", 404);
  return serializable(async (tx) => {
    const sync = await tx.sleepSync.findUnique({
      where: { userId },
      select: { publishing: true, syncedAt: true, importing: true },
    });
    if (!sync?.publishing) throw new DomainError("Unavailable.", 404);
    const now = Date.now();
    const today = dateKey("America/Phoenix", new Date(now));
    const day = dayFor(requested, today);
    if (sync.importing) return { day, today, nights: [], importing: true };
    return {
      day,
      today,
      nights: await nights(tx, userId, day, 30, completedSleepCutoff(now)),
      importing: false,
    };
  });
}
