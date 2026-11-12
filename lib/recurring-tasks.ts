import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { circleTimeZone } from "@/lib/circle-time";
import { DomainError } from "@/lib/errors";
import { getPrisma } from "@/lib/prisma";
import {
  isScheduledDay,
  MAX_RECURRING_TASKS,
  recurringTaskInputSchema,
  recurringTaskUpdateSchema,
} from "@/lib/recurring-task-policy";
import type { SocialRecurringTask } from "@/lib/social-types";
import { requiredApprovalsForCircle, taskDeadline } from "@/lib/task-policy";
import { dateKey, dayStart, requireDateKey, shiftDateKey } from "@/lib/time";
import { serializable } from "@/lib/transaction";

export function toSocialRecurringTask(task: {
  id: string;
  title: string;
  weekdays: number[];
  pausedAt: Date | null;
}): SocialRecurringTask {
  return {
    id: task.id,
    title: task.title,
    weekdays: task.weekdays,
    paused: task.pausedAt !== null,
  };
}

// Repeats that have not looked at today yet. Paused repeats and people who
// left the circle wait, so nothing is scheduled behind their back.
function dueFilter(circleId: string, day: Date, id?: string) {
  return {
    circleId,
    ...(id ? { id } : {}),
    pausedAt: null,
    scheduledThrough: { lt: day },
    user: { memberships: { some: { circleId } } },
  } satisfies Prisma.RecurringTaskWhereInput;
}

// Today's task starts with the circle's calendar day and keeps the ordinary
// 24 hour proof window, so every existing task rule applies unchanged.
async function scheduleDue(
  tx: Prisma.TransactionClient,
  circleId: string,
  timeZone: string,
  now: Date,
  id?: string,
) {
  const dayKey = dateKey(timeZone, now);
  const day = requireDateKey(dayKey);
  const due = await tx.recurringTask.findMany({
    where: dueFilter(circleId, day, id),
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (!due.length) return 0;
  const requiredApprovals = requiredApprovalsForCircle(
    await tx.membership.count({ where: { circleId } }),
  );
  const createdAt = dayStart(dayKey, timeZone);
  let count = 0;
  for (const repeat of due) {
    // Claim the day first. A competing run then finds nothing left to do.
    const claimed = await tx.recurringTask.updateMany({
      where: { id: repeat.id, scheduledThrough: { lt: day } },
      data: { scheduledThrough: day },
    });
    if (!claimed.count || !isScheduledDay(repeat.weekdays, dayKey)) continue;
    const task = await tx.commitment.create({
      data: {
        userId: repeat.userId,
        circleId,
        day,
        title: repeat.title,
        dueAt: taskDeadline(createdAt),
        requiredApprovals,
        recurringTaskId: repeat.id,
        createdAt,
      },
    });
    await tx.activityEvent.create({
      data: {
        circleId,
        actorId: repeat.userId,
        kind: "TASK_CREATED",
        entityId: task.id,
        summary: `set “${task.title}” for ${dayKey}`,
      },
    });
    count += 1;
  }
  return count;
}

// Safe to call often: one indexed read when nothing is due. Runs hourly with
// missed-task reconciliation and whenever a member opens the app, so a day's
// tasks exist as soon as anyone could look at them.
export async function scheduleRecurringTasks(
  circleId: string,
  now = new Date(),
  timeZone?: string,
) {
  const zone = timeZone ?? (await circleTimeZone(circleId));
  const day = requireDateKey(dateKey(zone, now));
  const due = await getPrisma().recurringTask.findFirst({
    where: dueFilter(circleId, day),
    select: { id: true },
  });
  if (!due) return 0;
  try {
    return await serializable(async (tx) =>
      scheduleDue(tx, circleId, await circleTimeZone(circleId, tx), now),
    );
  } catch (error) {
    // The unique (repeat, day) key means another run already made this task.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      return 0;
    throw error;
  }
}

export async function listRecurringTasks(userId: string, circleId: string) {
  const rows = await getPrisma().recurringTask.findMany({
    where: { userId, circleId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(toSocialRecurringTask);
}

export async function createRecurringTask(
  userId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = recurringTaskInputSchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError("Give the task a title and at least one day.");
  if (parsed.data.circleId && parsed.data.circleId !== circleId)
    throw new DomainError("Your circle changed. Refresh and try again.", 409);
  const { title, weekdays, startToday } = parsed.data;

  return serializable(async (tx) => {
    const existing = await tx.recurringTask.count({
      where: { userId, circleId },
    });
    if (existing >= MAX_RECURRING_TASKS)
      throw new DomainError(
        `You can keep up to ${MAX_RECURRING_TASKS} repeating tasks. Remove one first.`,
        409,
      );
    const timeZone = await circleTimeZone(circleId, tx);
    const dayKey = dateKey(timeZone, now);
    const repeat = await tx.recurringTask.create({
      data: {
        userId,
        circleId,
        title,
        weekdays,
        // Leaving today unclaimed lets the scheduler add today's task.
        scheduledThrough: requireDateKey(
          startToday ? shiftDateKey(dayKey, -1) : dayKey,
        ),
        createdAt: now,
      },
    });
    const startedToday =
      startToday &&
      (await scheduleDue(tx, circleId, timeZone, now, repeat.id)) > 0;
    return { repeat: toSocialRecurringTask(repeat), startedToday };
  });
}

export async function updateRecurringTask(
  id: string,
  userId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = recurringTaskUpdateSchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError("Give the task a title and at least one day.");
  const { title, weekdays, paused } = parsed.data;

  return serializable(async (tx) => {
    const current = await tx.recurringTask.findFirst({
      where: { id, userId, circleId },
    });
    if (!current) throw new DomainError("Repeating task not found.", 404);
    const timeZone = await circleTimeZone(circleId, tx);
    // Settle today under the old rules first, so an edit starts with the next
    // scheduled day and never rewrites a promise already made for today.
    await scheduleDue(tx, circleId, timeZone, now, id);
    const repeat = await tx.recurringTask.update({
      where: { id },
      data: {
        ...(title !== undefined ? { title } : {}),
        ...(weekdays !== undefined ? { weekdays } : {}),
        ...(paused === undefined
          ? {}
          : { pausedAt: paused ? (current.pausedAt ?? now) : null }),
      },
    });
    // Resuming picks today back up when it is a scheduled day.
    if (current.pausedAt && paused === false)
      await scheduleDue(tx, circleId, timeZone, now, id);
    return toSocialRecurringTask(repeat);
  });
}

// Tasks it already created stay in history as ordinary tasks.
export async function deleteRecurringTask(
  id: string,
  userId: string,
  circleId: string,
) {
  const removed = await getPrisma().recurringTask.deleteMany({
    where: { id, userId, circleId },
  });
  if (!removed.count) throw new DomainError("Repeating task not found.", 404);
}
