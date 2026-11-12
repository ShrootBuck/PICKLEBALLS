import { expect, test } from "bun:test";
import {
  isScheduledDay,
  nextScheduledDay,
  recurringTaskInputSchema,
  recurringTaskUpdateSchema,
  repeatLabel,
  weekdayOf,
} from "@/lib/recurring-task-policy";

// 2026-11-09 is a Monday.
const monWedFri = [1, 3, 5];

test("a calendar day's weekday never depends on a time zone", () => {
  expect(weekdayOf("2026-11-09")).toBe(1);
  expect(weekdayOf("2026-11-15")).toBe(0);
  expect(isScheduledDay(monWedFri, "2026-11-11")).toBe(true);
  expect(isScheduledDay(monWedFri, "2026-11-12")).toBe(false);
});

test("the next scheduled day is strictly later and wraps the week", () => {
  expect(nextScheduledDay(monWedFri, "2026-11-09")).toBe("2026-11-11");
  expect(nextScheduledDay(monWedFri, "2026-11-13")).toBe("2026-11-16");
  expect(nextScheduledDay([4], "2026-11-12")).toBe("2026-11-19");
  expect(nextScheduledDay([], "2026-11-12")).toBeNull();
});

test("repeat labels read naturally", () => {
  expect(repeatLabel([0, 1, 2, 3, 4, 5, 6])).toBe("Repeats every day");
  expect(repeatLabel([1, 2, 3, 4, 5])).toBe("Repeats on weekdays");
  expect(repeatLabel(monWedFri)).toBe("Repeats Mon, Wed, Fri");
});

test("a repeat needs a title and at least one distinct weekday", () => {
  expect(
    recurringTaskInputSchema.parse({ title: " Workout ", weekdays: [5, 1, 3] }),
  ).toEqual({ title: "Workout", weekdays: [1, 3, 5], startToday: true });
  for (const weekdays of [[], [1, 1], [7], [1.5]])
    expect(
      recurringTaskInputSchema.safeParse({ title: "Workout", weekdays })
        .success,
    ).toBe(false);
  expect(
    recurringTaskInputSchema.safeParse({ title: " ", weekdays: [1] }).success,
  ).toBe(false);
});

test("an update must change something", () => {
  expect(recurringTaskUpdateSchema.safeParse({}).success).toBe(false);
  expect(recurringTaskUpdateSchema.safeParse({ weekdays: [] }).success).toBe(
    false,
  );
  expect(recurringTaskUpdateSchema.parse({ paused: true })).toEqual({
    paused: true,
  });
});
