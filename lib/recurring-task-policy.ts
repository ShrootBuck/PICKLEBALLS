import { z } from "zod";
import { allowedCommunityText } from "@/lib/community-text";
import { scheduleLabel, weekdaysSchema } from "@/lib/streak-policy";
import { requireDateKey, shiftDateKey } from "@/lib/time";

export const MAX_RECURRING_TASKS = 20;

const title = z.string().trim().min(1).max(100).refine(allowedCommunityText);

export const recurringTaskInputSchema = z.object({
  title,
  weekdays: weekdaysSchema,
  circleId: z.string().trim().min(1).max(100).optional(),
  // Skipped when today is not one of the chosen days.
  startToday: z.boolean().default(true),
});

export const recurringTaskUpdateSchema = z
  .object({
    title: title.optional(),
    weekdays: weekdaysSchema.optional(),
    paused: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.weekdays !== undefined ||
      value.paused !== undefined,
    "Nothing to change.",
  );

// A date-only key already names its calendar day, so its weekday needs no zone.
export function weekdayOf(dayKey: string) {
  return requireDateKey(dayKey).getUTCDay();
}

export function isScheduledDay(weekdays: readonly number[], dayKey: string) {
  return weekdays.includes(weekdayOf(dayKey));
}

// The first scheduled day strictly after the given one.
export function nextScheduledDay(weekdays: readonly number[], dayKey: string) {
  for (let offset = 1; offset <= 7; offset++) {
    const next = shiftDateKey(dayKey, offset);
    if (isScheduledDay(weekdays, next)) return next;
  }
  return null;
}

export function repeatLabel(weekdays: readonly number[]) {
  const label = scheduleLabel(weekdays);
  if (weekdays.length === 7) return "Repeats every day";
  if (label === "Weekdays") return "Repeats on weekdays";
  return `Repeats ${label}`;
}
