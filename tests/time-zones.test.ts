import { expect, test } from "bun:test";
import { latestScreenTimeWeek } from "@/lib/screen-time";
import {
  isEntryDayOpen,
  slipWindow,
  summarizeStreak,
} from "@/lib/streak-policy";
import {
  dateKey,
  dayDueAt,
  dayStart,
  formatDayLong,
  formatDayShort,
  formatReplyTime,
  localDateTimeValue,
  normalizeTimeZone,
  parseLocalDateTime,
  zonedHour,
} from "@/lib/time";

const ny = "America/New_York";
test("one instant belongs to independent circle days across the date line", () => {
  const now = new Date("2026-10-25T04:00:00Z");
  expect(dateKey("America/Los_Angeles", now)).toBe("2026-10-24");
  expect(dateKey("Pacific/Kiritimati", now)).toBe("2026-10-25");
  expect(latestScreenTimeWeek("America/Los_Angeles", now)).toBe("2026-10-11");
  expect(latestScreenTimeWeek("Pacific/Kiritimati", now)).toBe("2026-10-18");
  expect(formatDayLong("2026-10-25")).toBe("Sunday, October 25, 2026");
  expect(formatDayShort("2026-10-25")).toBe("Sun, Oct 25");
});

test("calendar boundaries handle short, long, fractional, and missing-midnight days", () => {
  for (const [day, hours] of [
    ["2026-03-08", 23],
    ["2026-11-01", 25],
  ] as const) {
    expect(
      ((dayDueAt(day, ny)?.getTime() ?? Number.NaN) +
        1 -
        dayStart(day, ny).getTime()) /
        3600_000,
    ).toBe(hours);
  }
  expect(dayStart("2026-10-25", "Asia/Kathmandu").toISOString()).toBe(
    "2026-10-24T18:15:00.000Z",
  );
  expect(dayStart("2018-11-04", "America/Sao_Paulo").toISOString()).toBe(
    "2018-11-04T03:00:00.000Z",
  );
  expect(
    ((dayDueAt("2026-10-04", "Australia/Lord_Howe")?.getTime() ?? Number.NaN) +
      1 -
      dayStart("2026-10-04", "Australia/Lord_Howe").getTime()) /
      3600_000,
  ).toBe(23.5);
});

test("wall inputs reject clock gaps and choose the first repeated minute", () => {
  expect(parseLocalDateTime("2026-03-08T02:30", ny)).toBeNull();
  expect(parseLocalDateTime("2026-11-01T01:30", ny)?.toISOString()).toBe(
    "2026-11-01T05:30:00.000Z",
  );
  expect(parseLocalDateTime("2026-03-08T01:30", ny)?.toISOString()).toBe(
    "2026-03-08T06:30:00.000Z",
  );
  expect(parseLocalDateTime("2026-03-08T03:30", ny)?.toISOString()).toBe(
    "2026-03-08T07:30:00.000Z",
  );
  expect(parseLocalDateTime("2026-02-30T12:00", ny)).toBeNull();
  expect(parseLocalDateTime("2026-10-25T24:00", ny)).toBeNull();
  const instant = new Date("2026-10-25T03:45:12.123Z");
  expect(localDateTimeValue(instant, "Asia/Kathmandu", true)).toBe(
    "2026-10-25T09:30:12.123",
  );
  expect(zonedHour("Asia/Kathmandu", instant)).toBe(9);
  expect(formatReplyTime(instant, "Asia/Kathmandu")).toBe("Oct 25, 9:30 AM");
});

test("named zones are validated without fixed-offset or invalid fallbacks", () => {
  for (const zone of ["", "Mars/Olympus", "+05:00", "x".repeat(101)])
    expect(normalizeTimeZone(zone)).toBeNull();
  expect(normalizeTimeZone("US/Eastern")).not.toBeNull();
  expect(dateKey("US/Eastern", new Date("2026-10-25T01:00:00Z"))).toBe(
    dateKey(ny, new Date("2026-10-25T01:00:00Z")),
  );
  expect(normalizeTimeZone("UTC")).toBe("UTC");
});

test("streaks settle at local midnight and preserve stored start and retirement calendars", () => {
  const streak = {
    kind: "QUIT" as const,
    startedAt: "2026-03-07T18:00:00Z",
    startedDay: "2026-03-07",
    retiredAt: null,
  };
  expect(
    summarizeStreak(streak, [], ny, new Date("2026-03-09T03:59:59Z")).current,
  ).toBe(1);
  expect(
    summarizeStreak(streak, [], ny, new Date("2026-03-09T04:00:00Z")).current,
  ).toBe(2);
  const retired = {
    ...streak,
    retiredAt: "2026-03-09T04:00:00Z",
    retiredTimeZone: ny,
  };
  expect(summarizeStreak(retired, [], "America/Los_Angeles").current).toBe(2);
  expect(
    summarizeStreak(
      { ...streak, startedAt: "2026-03-08T01:00:00Z" },
      [],
      "Asia/Tokyo",
      new Date("2026-03-10T00:00:00Z"),
    ).startDay,
  ).toBe("2026-03-07");
});

test("entry windows use yesterday's midnight instead of the previous 24 hours", () => {
  const now = new Date("2026-03-09T04:30:00Z");
  expect(slipWindow("2026-03-01T00:00:00Z", ny, now).min.toISOString()).toBe(
    "2026-03-08T05:00:00.000Z",
  );
  expect(isEntryDayOpen("2026-03-07", ny, now)).toBe(false);
  expect(isEntryDayOpen("2026-03-08", ny, now)).toBe(true);
});
