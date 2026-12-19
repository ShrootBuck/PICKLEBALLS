import "server-only";
import { extractSleep } from "@/lib/ai";
import { DomainError } from "@/lib/errors";
import { sanitizeImage } from "@/lib/image";
import type { SleepBoard } from "@/lib/mobile-types";
import { blockedUserIds } from "@/lib/moderation";
import { getPrisma } from "@/lib/prisma";
import { validateSleepExtraction } from "@/lib/sleep";
import {
  dateKey,
  parseDateKey,
  requireDateKey,
  shiftDateKey,
} from "@/lib/time";
import { serializable } from "@/lib/transaction";

export async function sleepBoard(
  userId: string,
  circleId: string,
  timeZone: string,
  requested?: string | null,
): Promise<SleepBoard> {
  const today = dateKey(timeZone);
  const day =
    requested && parseDateKey(requested) && requested <= today
      ? requested
      : today;
  const db = getPrisma();
  const blocked = await blockedUserIds(userId);
  const [members, entries] = await Promise.all([
    db.membership.findMany({
      where: { circleId, userId: { notIn: blocked } },
      select: {
        userId: true,
        user: { select: { name: true, image: true, initials: true } },
        sleepEntries: {
          where: { wakeDate: requireDateKey(day) },
          select: { minutes: true },
        },
      },
      orderBy: { user: { name: "asc" } },
    }),
    db.sleepEntry.findMany({
      where: {
        userId,
        circleId,
        wakeDate: {
          gte: requireDateKey(shiftDateKey(today, -6)),
          lte: requireDateKey(today),
        },
      },
      select: { wakeDate: true, minutes: true },
    }),
  ]);
  const byDay = new Map(
    entries.map((row) => [
      row.wakeDate.toISOString().slice(0, 10),
      row.minutes,
    ]),
  );
  return {
    today,
    day,
    members: members.map((row) => ({
      userId: row.userId,
      ...row.user,
      minutes: row.sleepEntries[0]?.minutes ?? null,
    })),
    history: Array.from({ length: 7 }, (_, i) => {
      const date = shiftDateKey(today, i - 6);
      return { day: date, minutes: byDay.get(date) ?? null };
    }),
    average: entries.length
      ? Math.round(
          entries.reduce((sum, row) => sum + row.minutes, 0) / entries.length,
        )
      : null,
  };
}

// Bypass shared media storage and the persistent job queue entirely.
export async function readSleep(
  userId: string,
  circleId: string,
  today: string,
  file: File,
) {
  const image = await sanitizeImage(file);
  let raw: Awaited<ReturnType<typeof extractSleep>>;
  try {
    raw = await extractSleep(userId, circleId, today, image);
  } catch (error) {
    // A provider error can contain the image. Never forward it to the logger.
    if (error instanceof Error && error.message === "AI_RATE_LIMIT")
      throw new DomainError("Too many AI reads. Try again in an hour.", 429);
    throw new DomainError(
      "The screenshot reader is unavailable. Try again shortly.",
      503,
    );
  }
  const minutes = validateSleepExtraction(raw, today);
  return serializable(async (tx) => {
    const member = await tx.membership.findUnique({
      where: { userId_circleId: { userId, circleId } },
      select: { circle: { select: { timeZone: true } } },
    });
    if (!member || dateKey(member.circle.timeZone) !== today)
      throw new DomainError(
        "Your circle or date changed. Reload before sharing.",
        409,
      );
    const key = { userId, circleId, wakeDate: requireDateKey(today) };
    return tx.sleepEntry.upsert({
      where: { userId_circleId_wakeDate: key },
      create: { ...key, minutes },
      update: { minutes },
      select: { minutes: true },
    });
  });
}
