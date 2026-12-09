import { queueReplyMedia } from "@/lib/deletion-storage";
import { normalizeMentions } from "@/lib/mention-access";
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { circleTimeZone } from "@/lib/circle-time";
import { DomainError } from "@/lib/errors";
import { blockedUserIds, isBlockedPair } from "@/lib/moderation";
import { streakHref } from "@/lib/navigation";
import {
  createNotificationAndPush,
  getNotificationPrefsByUser,
  notifyMentions,
  withNotifications,
} from "@/lib/notifications";
import { createPost } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";
import { socialAuthorSelect } from "@/lib/social-data";
import {
  breakResumeDay,
  createStreakSchema,
  crossedMilestones,
  isEntryDayOpen,
  isStreakOffDay,
  type StreakSummary,
  type StreakView,
  scheduledWeekdays,
  slipWindow,
  streakActionSchema,
  streakActions,
  streakAmountError,
  streakEntrySchema,
  streakHistory,
  summarizeStreak,
  toCardSummary,
} from "@/lib/streak-policy";
import {
  dateKey,
  parseLocalDateTime,
  requireDateKey,
  shiftDateKey,
  zonedHour,
} from "@/lib/time";
import { legacyTimeZone } from "@/lib/time-zone-schema";
import { serializable } from "@/lib/transaction";

const entrySelect = {
  id: true,
  day: true,
  kind: true,
  occurredAt: true,
  costCents: true,
  units: true,
  note: true,
} as const;

function streakInclude(viewerId: string, now: Date, timeZone: string) {
  return {
    schedules: true,
    breaks: true,
    user: { select: socialAuthorSelect },
    entries: {
      select: entrySelect,
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    },
    nudges: {
      where: {
        senderId: viewerId,
        day: requireDateKey(dateKey(timeZone, now)),
      },
      select: { senderId: true },
    },
  } satisfies Prisma.StreakInclude;
}

type StreakRow = Prisma.StreakGetPayload<{
  include: ReturnType<typeof streakInclude>;
}>;

const dayKey = (day: Date) => day.toISOString().slice(0, 10);
const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

function toStreakView(
  row: StreakRow,
  viewerId: string,
  summary: StreakSummary,
): StreakView {
  const latestSchedule = [...row.schedules].sort(
    (a, b) => b.fromDay.getTime() - a.fromDay.getTime(),
  )[0];
  const pause = row.breaks.find(
    (item) => item.resumeDay === null || dayKey(item.resumeDay) > summary.today,
  );
  return {
    id: row.id,
    circleId: row.circleId,
    title: row.title,
    kind: row.kind,
    visibility: row.visibility,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    retiredAt: row.retiredAt?.toISOString() ?? null,
    dailyCostCents: row.dailyCostCents,
    dailyUnits: row.dailyUnits,
    unitLabel: row.unitLabel,
    owner: row.user,
    mine: row.userId === viewerId,
    nudged: row.nudges.length > 0,
    summary: toCardSummary(summary),
    weekdays: latestSchedule?.weekdays ?? scheduledWeekdays(row, summary.today),
    scheduleStartsOn:
      latestSchedule && dayKey(latestSchedule.fromDay) > summary.today
        ? dayKey(latestSchedule.fromDay)
        : null,
    break: pause
      ? {
          startDay: dayKey(pause.startDay),
          resumeDay: pause.resumeDay ? dayKey(pause.resumeDay) : null,
        }
      : null,
  };
}

async function requireMember(
  tx: Prisma.TransactionClient,
  userId: string,
  circleId: string,
) {
  if (
    !(await tx.membership.findUnique({
      where: { userId_circleId: { userId, circleId } },
    }))
  )
    throw new DomainError("You are no longer in this circle.", 403);
}

// Private streaks are indistinguishable from missing ones for everyone else.
async function loadOwnStreak(
  tx: Prisma.TransactionClient,
  streakId: string,
  userId: string,
  circleId: string,
) {
  const streak = await tx.streak.findFirst({
    where: { id: streakId, circleId },
    include: {
      schedules: true,
      breaks: true,
      entries: {
        select: entrySelect,
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!streak || (streak.visibility === "PRIVATE" && streak.userId !== userId))
    throw new DomainError("Streak not found.", 404);
  if (streak.userId !== userId)
    throw new DomainError(
      "Only the person keeping this streak can change it.",
      403,
    );
  return streak;
}

function firstIssue(
  result: { error?: { issues: { message: string }[] } },
  fallback: string,
) {
  return result.error?.issues[0]?.message ?? fallback;
}

export async function createStreak(
  userId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = createStreakSchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError(firstIssue(parsed, "Check the streak fields."));
  const { circleId: requested, weekdays, ...data } = parsed.data;
  if (requested !== circleId)
    throw new DomainError("Your circle changed. Refresh and try again.", 409);
  return serializable(async (tx) => {
    await requireMember(tx, userId, circleId);
    const timeZone = await circleTimeZone(circleId, tx);
    const streak = await tx.streak.create({
      data: {
        ...data,
        userId,
        circleId,
        startedAt: now,
        startedDay: requireDateKey(dateKey(timeZone, now)),
        schedules: {
          create: { fromDay: requireDateKey(dateKey(timeZone, now)), weekdays },
        },
      },
    });
    if (streak.visibility === "CIRCLE") {
      await createStreakPost(tx, {
        streakId: streak.id,
        userId,
        circleId,
        kind: "STARTED",
        count: 0,
        dedupeKey: "started",
        createdAt: now,
      });
      await tx.activityEvent.create({
        data: {
          circleId,
          actorId: userId,
          kind: "STREAK_STARTED",
          entityId: streak.id,
          summary: `started a streak: ${streak.title}`,
        },
      });
    }
    return streak;
  });
}

export async function changeStreak(
  streakId: string,
  userId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = streakActionSchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError(firstIssue(parsed, "Check the streak fields."));
  const action = parsed.data;
  return serializable(async (tx) => {
    await requireMember(tx, userId, circleId);
    const timeZone = await circleTimeZone(circleId, tx);
    const streak = await loadOwnStreak(tx, streakId, userId, circleId);
    const {
      entries,
      schedules: _schedules,
      breaks: _breaks,
      ...current
    } = streak;
    if (streak.status === "RETIRED") {
      if (action.action === "retire") return current;
      throw new DomainError("Retired streaks can’t be changed.", 409);
    }
    if (action.action === "details") {
      const { action: _action, weekdays, ...details } = action;
      if (streak.kind === "QUIT") {
        const summary = summarizeStreak(streak, entries, timeZone, now);
        const recorded = new Set(
          entries
            .filter((entry) => entry.kind === "CLEAN")
            .map((entry) => dayKey(entry.day)),
        );
        const automatic = summary.days.filter(
          (day) =>
            day.day < summary.today &&
            day.state !== "off" &&
            !recorded.has(day.day),
        );
        if (automatic.length)
          await tx.streakEntry.createMany({
            data: automatic.map((day) => ({
              streakId,
              day: requireDateKey(day.day),
              kind: "CLEAN" as const,
              occurredAt: now,
              costCents: streak.dailyCostCents,
              units: streak.dailyUnits,
            })),
          });
      }
      const message = streakAmountError(details, streak.kind);
      if (message) throw new DomainError(message);
      // Existing days retain their original rules. Multiple edits in one day
      // replace only tomorrow's revision, including reverting an earlier edit.
      const tomorrow = shiftDateKey(dateKey(timeZone, now), 1);
      if (
        weekdays &&
        weekdays.join() !== scheduledWeekdays(streak, tomorrow).join()
      ) {
        const fromDay = requireDateKey(tomorrow);
        await tx.streakSchedule.upsert({
          where: { streakId_fromDay: { streakId, fromDay } },
          create: { streakId, fromDay, weekdays },
          update: { weekdays },
        });
      }
      return tx.streak.update({ where: { id: streak.id }, data: details });
    }
    const today = dateKey(timeZone, now);
    const pause = streak.breaks.find(
      (item) => item.resumeDay === null || dayKey(item.resumeDay) > today,
    );
    if (action.action === "pause") {
      if (pause) return current;
      // Never hide a result already recorded today.
      const startDay = entries.some((entry) => dayKey(entry.day) === today)
        ? shiftDateKey(today, 1)
        : today;
      const resumeDay = breakResumeDay(startDay, action.length);
      await tx.streakBreak.create({
        data: {
          streakId,
          startDay: requireDateKey(startDay),
          resumeDay: resumeDay ? requireDateKey(resumeDay) : null,
        },
      });
      return current;
    }
    if (action.action === "resume") {
      if (pause) {
        if (dayKey(pause.startDay) >= today)
          await tx.streakBreak.delete({ where: { id: pause.id } });
        else
          await tx.streakBreak.update({
            where: { id: pause.id },
            data: { resumeDay: requireDateKey(today) },
          });
      }
      return current;
    }
    const summary = summarizeStreak(streak, entries, timeZone, now);
    const retired = await tx.streak.update({
      where: { id: streak.id },
      data: { status: "RETIRED", retiredAt: now, retiredTimeZone: timeZone },
    });
    if (streak.visibility === "CIRCLE") {
      await createStreakPost(tx, {
        streakId: streak.id,
        userId,
        circleId,
        kind: "RETIRED",
        count: summary.current,
        costCents: summary.allTime.costCents || null,
        units: summary.allTime.units || null,
        dedupeKey: "retired",
        createdAt: now,
      });
      await tx.activityEvent.create({
        data: {
          circleId,
          actorId: userId,
          kind: "STREAK_RETIRED",
          entityId: streak.id,
          summary: `retired “${streak.title}” after ${days(summary.current)}`,
        },
      });
    }
    return retired;
  });
}

export async function deleteStreak(
  streakId: string,
  userId: string,
  circleId: string,
) {
  return serializable(async (tx) => {
    const streak = await loadOwnStreak(tx, streakId, userId, circleId);
    await queueReplyMedia(tx, {
      post: { streakEvent: { is: { streakId: streak.id } } },
    });
    const events = await tx.streakEvent.findMany({
      where: { streakId: streak.id },
      select: { id: true },
    });
    const ids = [streak.id, ...events.map((event) => event.id)];
    await tx.activityEvent.deleteMany({
      where: { circleId, entityId: { in: ids } },
    });
    await tx.notification.deleteMany({
      where: { circleId, entityId: { in: ids } },
    });
    await tx.streak.delete({ where: { id: streak.id } });
    return { id: streak.id };
  });
}

// Circle streak starts, milestones and retirements are posts.
async function createStreakPost(
  tx: Prisma.TransactionClient,
  event: {
    streakId: string;
    userId: string;
    circleId: string;
    kind: "STARTED" | "MILESTONE" | "RETIRED";
    count: number;
    costCents?: number | null;
    units?: number | null;
    dedupeKey: string;
    createdAt: Date;
  },
) {
  const post = await createPost(tx, {
    kind: "STREAK",
    circleId: event.circleId,
    authorId: event.userId,
    createdAt: event.createdAt,
  });
  return tx.streakEvent.create({
    data: {
      id: post.id,
      streakId: event.streakId,
      kind: event.kind,
      count: event.count,
      costCents: event.costCents ?? null,
      units: event.units ?? null,
      dedupeKey: event.dedupeKey,
    },
  });
}

async function postMilestones(
  tx: Prisma.TransactionClient,
  streak: {
    id: string;
    userId: string;
    circleId: string;
    title: string;
    visibility: string;
  },
  after: StreakSummary,
  milestones: number[],
  now: Date,
) {
  const { userId, circleId } = streak;
  if (streak.visibility === "CIRCLE" && milestones.length) {
    const keys = new Map(
      milestones.map((count) => [
        count,
        `milestone:${count}:${after.runStartDay}`,
      ]),
    );
    const posted = new Set(
      (
        await tx.streakEvent.findMany({
          where: {
            streakId: streak.id,
            dedupeKey: { in: [...keys.values()] },
          },
          select: { dedupeKey: true },
        })
      ).map((event) => event.dedupeKey),
    );
    for (const [count, dedupeKey] of keys) {
      if (posted.has(dedupeKey)) continue;
      await createStreakPost(tx, {
        streakId: streak.id,
        userId,
        circleId,
        kind: "MILESTONE",
        count,
        costCents: after.run.costCents || null,
        units: after.run.units || null,
        dedupeKey,
        createdAt: now,
      });
      await tx.activityEvent.create({
        data: {
          circleId,
          actorId: userId,
          kind: "STREAK_MILESTONE",
          entityId: streak.id,
          summary: `hit ${days(count)} on “${streak.title}”`,
        },
      });
    }
  }
}

export async function addStreakEntry(
  streakId: string,
  userId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = streakEntrySchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError(firstIssue(parsed, "Check your entry."));
  const action = parsed.data;
  return withNotifications(async (tx, notifications) => {
    await requireMember(tx, userId, circleId);
    const timeZone = await circleTimeZone(circleId, tx);
    const streak = await loadOwnStreak(tx, streakId, userId, circleId);
    if (streak.status !== "ACTIVE")
      throw new DomainError("This streak is retired.", 409);
    if ((action.timeZone ?? legacyTimeZone) !== timeZone)
      throw new DomainError(
        "Your circle's time zone changed. Refresh before logging this entry.",
        409,
      );
    const before = summarizeStreak(streak, streak.entries, timeZone, now);
    function requireScheduledDay(day: string) {
      if (isStreakOffDay(streak, day))
        throw new DomainError(
          "That's an off day. It doesn't need a check-in.",
          409,
        );
    }
    const note = action.note
      ? await normalizeMentions(action.note, userId, { circleId }, tx, 280)
      : null;
    let entries = streak.entries;
    if (action.action === "slip") {
      if (streak.kind !== "QUIT")
        throw new DomainError(
          "Build streaks can’t slip. Log the days you do it.",
        );
      const chosen = action.occurredAt
        ? parseLocalDateTime(action.occurredAt, timeZone)
        : now;
      if (!chosen) throw new DomainError("Choose a valid time.");
      const window = slipWindow(streak.startedAt, timeZone, now);
      // datetime-local inputs have minute precision, so allow the current minute.
      if (chosen.getTime() > now.getTime() + 60_000)
        throw new DomainError("That time hasn’t happened yet.");
      if (chosen.getTime() < window.min.getTime() - 60_000)
        throw new DomainError(
          "Slips can be logged for yesterday or today, after the streak started.",
          409,
        );
      const occurredAt = new Date(
        Math.min(
          now.getTime(),
          Math.max(chosen.getTime(), window.min.getTime()),
        ),
      );
      const day = dateKey(timeZone, occurredAt);
      requireScheduledDay(day);
      // Keep saved daily amounts and notes. A slip overrides the clean result.
      const entry = await tx.streakEntry.create({
        data: {
          streakId: streak.id,
          day: requireDateKey(day),
          kind: "SLIP",
          occurredAt,
          note,
        },
        select: entrySelect,
      });
      entries = [...entries, entry];
    } else {
      if (streak.kind !== "BUILD")
        throw new DomainError(
          "Quit streaks count automatically. Log a slip instead.",
        );
      if (
        (action.day !== before.today && action.day !== before.yesterday) ||
        action.day < before.startDay
      )
        throw new DomainError("You can log today or yesterday.", 409);
      requireScheduledDay(action.day);
      const entry = await tx.streakEntry.create({
        data: {
          streakId: streak.id,
          day: requireDateKey(action.day),
          kind: "LOG",
          occurredAt: now,
          units: streak.unitLabel ? (action.units ?? streak.dailyUnits) : null,
          note,
        },
        select: entrySelect,
      });
      entries = [...entries, entry];
    }
    const after = summarizeStreak(streak, entries, timeZone, now);
    const milestones = crossedMilestones(before.settled, after.settled);
    await postMilestones(tx, streak, after, milestones, now);
    const entry = entries.at(-1);
    if (streak.visibility === "CIRCLE" && entry)
      await notifyMentions(
        {
          actorId: userId,
          circleId,
          body: note ?? "",
          sourceKey: `streak-entry:${entry.id}`,
          entityId: streak.id,
          url: `${streakHref(circleId, streak.id)}#entry-${entry.id}`,
          contextLabel: "a streak note",
        },
        notifications,
      );
    return {
      entry,
      summary: toCardSummary(after),
      milestone: milestones.at(-1) ?? null,
    };
  });
}

export async function removeStreakEntry(
  streakId: string,
  entryId: string,
  userId: string,
  circleId: string,
  now = new Date(),
) {
  return serializable(async (tx) => {
    await requireMember(tx, userId, circleId);
    const timeZone = await circleTimeZone(circleId, tx);
    const streak = await loadOwnStreak(tx, streakId, userId, circleId);
    if (streak.status !== "ACTIVE")
      throw new DomainError("Retired streaks can’t be changed.", 409);
    const entry = streak.entries.find((item) => item.id === entryId);
    if (!entry) throw new DomainError("Entry not found.", 404);
    if (!isEntryDayOpen(dayKey(entry.day), timeZone, now))
      throw new DomainError(
        "That day is locked in. Entries can be undone until the end of the next day.",
        409,
      );
    if (entry.kind === "CLEAN")
      throw new DomainError(
        "Clean days count automatically. Log a slip instead.",
        409,
      );
    await tx.streakEntry.delete({ where: { id: entry.id } });
    await tx.notification.deleteMany({
      where: {
        circleId,
        dedupeKey: { startsWith: `streak-entry:${entry.id}:` },
      },
    });
    return { id: entry.id };
  });
}

export async function nudgeStreak(
  streakId: string,
  senderId: string,
  circleId: string,
  now = new Date(),
) {
  return withNotifications(async (tx, notifications) => {
    await requireMember(tx, senderId, circleId);
    const timeZone = await circleTimeZone(circleId, tx);
    const streak = await tx.streak.findFirst({
      where: { id: streakId, circleId, visibility: "CIRCLE" },
      include: {
        entries: { select: entrySelect },
        schedules: true,
        breaks: true,
      },
    });
    if (!streak) throw new DomainError("Streak not found.", 404);
    if (await isBlockedPair(senderId, streak.userId, tx))
      throw new DomainError("Streak unavailable.", 404);
    if (streak.userId === senderId)
      throw new DomainError("You can’t nudge yourself. Log it instead.");
    if (streak.status !== "ACTIVE")
      throw new DomainError("This streak is retired.", 409);
    await requireMember(tx, streak.userId, circleId).catch(() => {
      throw new DomainError("Streak not found.", 404);
    });
    const summary = summarizeStreak(streak, streak.entries, timeZone, now);
    if (!streakActions(streak, summary).needsLog)
      throw new DomainError(
        "They’re caught up. There’s nothing to nudge about right now.",
        409,
      );
    const created = await tx.streakNudge.createMany({
      data: [{ streakId, senderId, day: requireDateKey(summary.today) }],
      skipDuplicates: true,
    });
    if (!created.count) return { nudged: true };
    const sender = await tx.user.findUnique({
      where: { id: senderId },
      select: { name: true },
    });
    await createNotificationAndPush(
      {
        recipientId: streak.userId,
        actorId: senderId,
        circleId,
        kind: "STREAK_NUDGE",
        entityId: streak.id,
        title: `${sender?.name ?? "A friend"} nudged you about “${streak.title}”`,
        body: "Log today when you complete it.",
        data: { url: streakHref(circleId, streak.id) },
        dedupeKey: `streak-nudge:${streak.id}:${senderId}:${summary.today}`,
      },
      notifications,
    );
    return { nudged: true };
  });
}

function visibleTo(viewerId: string) {
  return { OR: [{ visibility: "CIRCLE" as const }, { userId: viewerId }] };
}

export async function getStreakBoard(
  circleId: string,
  viewerId: string,
  now = new Date(),
) {
  const prisma = getPrisma();
  await requireMember(prisma, viewerId, circleId);
  const timeZone = await circleTimeZone(circleId, prisma);
  const [rows, members] = await Promise.all([
    prisma.streak.findMany({
      where: {
        circleId,
        status: "ACTIVE",
        ...visibleTo(viewerId),
        userId: { notIn: await blockedUserIds(viewerId) },
        user: { memberships: { some: { circleId } } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: streakInclude(viewerId, now, timeZone),
    }),
    prisma.membership.findMany({
      where: { circleId, userId: { not: viewerId } },
      orderBy: { createdAt: "asc" },
      select: { user: { select: socialAuthorSelect } },
    }),
  ]);
  const views = rows.map((row) =>
    toStreakView(
      row,
      viewerId,
      summarizeStreak(row, row.entries, timeZone, now),
    ),
  );
  return {
    mine: views.filter((view) => view.mine),
    circle: members
      .map(({ user }) => ({
        member: user,
        streaks: views.filter((view) => view.owner.id === user.id),
      }))
      .filter((group) => group.streaks.length > 0),
  };
}

// Your own positive streaks that still need a log today.
export async function getStreaksNeedingLog(
  circleId: string,
  viewerId: string,
  now = new Date(),
) {
  const timeZone = await circleTimeZone(circleId);
  const rows = await getPrisma().streak.findMany({
    where: { circleId, userId: viewerId, status: "ACTIVE" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: streakInclude(viewerId, now, timeZone),
  });
  return rows
    .map((row) =>
      toStreakView(
        row,
        viewerId,
        summarizeStreak(row, row.entries, timeZone, now),
      ),
    )
    .filter((view) => streakActions(view, view.summary).needsLog);
}

export async function getMemberStreaks(
  circleId: string,
  memberId: string,
  viewerId: string,
  now = new Date(),
) {
  const timeZone = await circleTimeZone(circleId);
  const rows = await getPrisma().streak.findMany({
    where: {
      circleId,
      userId: memberId,
      AND: [{ userId: { notIn: await blockedUserIds(viewerId) } }],
      ...(memberId === viewerId ? {} : { visibility: "CIRCLE" as const }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: streakInclude(viewerId, now, timeZone),
  });
  const views = rows.map((row) =>
    toStreakView(
      row,
      viewerId,
      summarizeStreak(row, row.entries, timeZone, now),
    ),
  );
  return {
    active: views.filter((view) => view.status === "ACTIVE"),
    retired: views.filter((view) => view.status === "RETIRED"),
  };
}

export async function getStreakDetail(
  circleId: string,
  streakId: string,
  viewerId: string,
  now = new Date(),
) {
  const prisma = getPrisma();
  await requireMember(prisma, viewerId, circleId);
  const timeZone = await circleTimeZone(circleId, prisma);
  const row = await prisma.streak.findFirst({
    where: {
      id: streakId,
      circleId,
      ...visibleTo(viewerId),
      userId: { notIn: await blockedUserIds(viewerId) },
      user: { memberships: { some: { circleId } } },
    },
    include: {
      ...streakInclude(viewerId, now, timeZone),
      events: {
        where: { kind: { not: "STARTED" } },
        orderBy: [{ post: { createdAt: "desc" } }, { id: "desc" }],
        select: {
          id: true,
          kind: true,
          count: true,
          post: {
            select: {
              createdAt: true,
              _count: { select: { likes: true, replies: true } },
            },
          },
        },
      },
    },
  });
  if (!row) return null;
  const summary = summarizeStreak(row, row.entries, timeZone, now);
  const mine = row.userId === viewerId;
  return {
    streak: toStreakView(row, viewerId, summary),
    days: summary.days.map(({ day, state, units }) => ({ day, state, units })),
    history: streakHistory(summary, row.entries, {
      canUndo: mine && row.status === "ACTIVE",
    }),
    events: row.events.map((event) => ({
      id: event.id,
      kind: event.kind,
      count: event.count,
      createdAt: event.post.createdAt.toISOString(),
      likes: event.post._count.likes,
      comments: event.post._count.replies,
    })),
  };
}

function listNames(items: { title: string }[]) {
  const names = items.map((item) => item.title);
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

// Runs every fifteen minutes, including fractional-offset zones. Each reminder slot is sent at most once per person, circle, and
// circle calendar day, and only while something is still waiting.
export async function sendStreakReminders(now = new Date()) {
  const prisma = getPrisma();
  // Quit milestones advance with time, independently of logging or reminder preferences.
  const quitStreaks = await prisma.streak.findMany({
    where: { status: "ACTIVE", kind: "QUIT", visibility: "CIRCLE" },
    select: { id: true, userId: true, circleId: true },
  });
  for (const row of quitStreaks) {
    await serializable(async (tx) => {
      const streak = await tx.streak.findUnique({
        where: { id: row.id },
        include: {
          entries: { select: entrySelect },
          schedules: true,
          breaks: true,
        },
      });
      if (streak?.status !== "ACTIVE" || streak.visibility !== "CIRCLE") return;
      if (
        !(await tx.membership.findUnique({
          where: {
            userId_circleId: {
              userId: streak.userId,
              circleId: streak.circleId,
            },
          },
        }))
      )
        return;
      const timeZone = await circleTimeZone(streak.circleId, tx);
      const summary = summarizeStreak(streak, streak.entries, timeZone, now);
      await postMilestones(
        tx,
        streak,
        summary,
        crossedMilestones(0, summary.settled),
        now,
      );
    });
  }
  const oldestDay = shiftDateKey(dateKey("UTC", now), -2);
  const rows = await prisma.streak.findMany({
    where: { status: "ACTIVE" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      userId: true,
      circleId: true,
      circle: { select: { timeZone: true } },
      kind: true,
      title: true,
      startedAt: true,
      startedDay: true,
      retiredTimeZone: true,
      retiredAt: true,
      schedules: true,
      breaks: true,
      // Today's and yesterday's states only depend on their own entries.
      entries: {
        where: { day: { gte: requireDateKey(oldestDay) } },
        select: entrySelect,
      },
    },
  });
  if (!rows.length) return { sent: 0 };
  const userIds = [...new Set(rows.map((row) => row.userId))];
  const [memberships, prefsFor] = await Promise.all([
    prisma.membership.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, circleId: true },
    }),
    getNotificationPrefsByUser(userIds, prisma),
  ]);
  const members = new Set(
    memberships.map((item) => `${item.userId}:${item.circleId}`),
  );
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.userId}:${row.circleId}`;
    if (!members.has(key)) continue;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  let sent = 0;
  for (const group of groups.values()) {
    const { userId, circleId, circle } = group[0];
    const timeZone = circle.timeZone;
    const today = dateKey(timeZone, now);
    const hour = zonedHour(timeZone, now);
    const prefs = prefsFor(userId);
    const states = group.map((row) => ({
      row,
      summary: summarizeStreak(row, row.entries, timeZone, now),
    }));
    const breaking = states
      .filter(
        (item) =>
          item.row.kind === "BUILD" && item.summary.todayState === "pending",
      )
      .map((item) => item.row);
    const messages: { slot: string; title: string; body: string }[] = [];
    // Remind only about today, never ask someone to confirm yesterday.
    if (
      prefs.streakReminders &&
      hour >= prefs.streakMorningHour &&
      (hour < prefs.streakEveningHour ||
        prefs.streakMorningHour >= prefs.streakEveningHour)
    ) {
      const waiting = breaking;
      if (waiting.length)
        messages.push({
          slot: "morning",
          title: "Your streaks today",
          body: `Log ${listNames(waiting)} when you complete ${waiting.length === 1 ? "it" : "them"} today.`,
        });
    }
    if (hour >= prefs.streakEveningHour) {
      const warn = prefs.streakWarnings ? breaking : [];
      const waiting = prefs.streakReminders
        ? states
            .filter(
              (item) =>
                item.row.kind === "BUILD" &&
                item.summary.todayState === "pending" &&
                !warn.includes(item.row),
            )
            .map((item) => item.row)
        : [];
      if (warn.length)
        messages.push({
          slot: "evening",
          title:
            warn.length === 1
              ? `“${warn[0].title}” breaks at midnight`
              : `${warn.length} streaks break at midnight`,
          body: `Log today for ${listNames(warn)} to keep ${warn.length === 1 ? "it" : "them"} alive.${waiting.length ? ` Still waiting today: ${listNames(waiting)}.` : ""}`,
        });
      else if (waiting.length)
        messages.push({
          slot: "evening",
          title:
            waiting.length === 1
              ? `“${waiting[0].title}” is waiting`
              : `${waiting.length} streaks are waiting`,
          body: `Did you do ${waiting.length === 1 ? "it" : "them"} today? Log it to count the day.`,
        });
    }
    for (const message of messages) {
      const dedupeKey = `streak-reminder:${message.slot}:${userId}:${circleId}:${today}`;
      // Repeat runs this hour or later today must not push again.
      if (
        await prisma.notification.findUnique({
          where: { dedupeKey },
          select: { id: true },
        })
      )
        continue;
      await createNotificationAndPush({
        recipientId: userId,
        actorId: userId,
        allowSelf: true,
        circleId,
        kind: "STREAK_REMINDER",
        title: message.title,
        body: message.body,
        data: { url: `/streaks?${new URLSearchParams({ circle: circleId })}` },
        dedupeKey,
        prefs,
      });
      sent += 1;
    }
  }
  return { sent };
}
