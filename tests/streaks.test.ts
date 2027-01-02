import { describe, expect, test } from "bun:test";
import {
  breakResumeDay,
  createStreakSchema,
  crossedMilestones,
  formatElapsed,
  formatStreakMoney,
  formatStreakUnits,
  highestMilestone,
  hundredthsToInput,
  isStreakMilestone,
  milestoneProgress,
  nextMilestone,
  parseMoneyInput,
  parseUnitsInput,
  type StreakEntrySource,
  slipWindow,
  streakActionSchema,
  streakActions,
  streakEntrySchema,
  streakHistory,
  streakTier,
  summarizeStreak,
  toCardSummary,
} from "@/lib/streak-policy";
import { dateKey } from "@/lib/time";

// Phoenix is UTC-7 all year. Monday, September 28, 2026 at 10:00 Phoenix.
const startedAt = new Date("2026-09-28T17:00:00Z");
const at = (day: string, hour = 9) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() + (hour + 7) * 3_600_000);
const quit = { kind: "QUIT" as const, startedAt, retiredAt: null };
const build = { kind: "BUILD" as const, startedAt, retiredAt: null };
const clean = (day: string, costCents = 500, units = 300) =>
  ({
    day,
    kind: "CLEAN",
    occurredAt: at(day, 32),
    costCents,
    units,
  }) satisfies StreakEntrySource;
const slip = (when: Date) =>
  ({
    day: dateKey("America/Phoenix", when),
    kind: "SLIP",
    occurredAt: when,
    costCents: null,
    units: null,
  }) satisfies StreakEntrySource;
const log = (day: string, units: number | null = 1000) =>
  ({
    day,
    kind: "LOG",
    occurredAt: at(day, 20),
    costCents: null,
    units,
  }) satisfies StreakEntrySource;

describe("quit streaks", () => {
  test("a clean day counts automatically after it ends", () => {
    const sameDay = summarizeStreak(
      quit,
      [],
      "America/Phoenix",
      at("2026-09-28", 21),
    );
    expect(sameDay.current).toBe(0);
    expect(sameDay.todayState).toBe("pending");
    expect(sameDay.yesterdayState).toBeNull();
    expect(streakActions({ ...quit, status: "ACTIVE" }, sameDay)).toEqual({
      logDays: [],
      canSlip: true,
      needsLog: false,
      breaksTonight: false,
    });

    const nextMorning = summarizeStreak(
      quit,
      [],
      "America/Phoenix",
      at("2026-09-29"),
    );
    expect(nextMorning.yesterdayState).toBe("done");
    expect(nextMorning.current).toBe(1);
    const actions = streakActions({ ...quit, status: "ACTIVE" }, nextMorning);
    expect(actions.needsLog).toBe(false);
    expect(actions.breaksTonight).toBe(false);

    const confirmed = summarizeStreak(
      quit,
      [clean("2026-09-28")],
      "America/Phoenix",
      at("2026-09-29"),
    );
    expect(confirmed.current).toBe(1);
    expect(confirmed.settled).toBe(1);
    expect(confirmed.run).toEqual({ costCents: 500, units: 300 });
  });

  test("unlogged quit days keep counting and accumulate default savings", () => {
    const streak = { ...quit, dailyCostCents: 500, dailyUnits: 300 };
    const summary = summarizeStreak(
      streak,
      [],
      "America/Phoenix",
      at("2026-10-02"),
    );
    expect(summary.days.map((day) => day.state)).toEqual([
      "done",
      "done",
      "done",
      "done",
      "pending",
    ]);
    expect(summary.current).toBe(4);
    expect(summary.longest).toBe(4);
    expect(summary.runStartedAt).toBe(startedAt.toISOString());
    expect(summary.allTime).toEqual({ costCents: 2000, units: 1200 });
    const corrected = summarizeStreak(
      streak,
      [slip(at("2026-10-01", 22))],
      "America/Phoenix",
      at("2026-10-02"),
    );
    expect(corrected.current).toBe(0);
    expect(corrected.longest).toBe(3);
    expect(corrected.allTime.costCents).toBe(1500);
    expect(corrected.runStartedAt).toBe(at("2026-10-01", 22).toISOString());
    expect(
      summarizeStreak(streak, [], "America/Phoenix", at("2026-10-02")).current,
    ).toBe(4);
  });

  test("several slips in a day reset once and restart the clock at the latest", () => {
    const first = at("2026-10-01", 9);
    const latest = at("2026-10-01", 15);
    const summary = summarizeStreak(
      quit,
      [
        clean("2026-09-28"),
        clean("2026-09-29"),
        clean("2026-09-30"),
        slip(first),
        slip(latest),
      ],
      "America/Phoenix",
      at("2026-10-01", 18),
    );
    expect(summary.todayState).toBe("slipped");
    expect(summary.current).toBe(0);
    expect(summary.longest).toBe(3);
    expect(summary.slips).toBe(2);
    expect(summary.slipsThisMonth).toBe(2);
    expect(summary.runStartedAt).toBe(latest.toISOString());
    expect(summary.lastSlipAt).toBe(latest.toISOString());
    expect(summary.runStartDay).toBe("2026-10-02");
  });

  test("a slip outranks a clean confirmation for the same day", () => {
    const summary = summarizeStreak(
      quit,
      [clean("2026-09-28"), slip(at("2026-09-28", 22))],
      "America/Phoenix",
      at("2026-09-29"),
    );
    expect(summary.yesterdayState).toBe("slipped");
    expect(summary.current).toBe(0);
    expect(summary.allTime.costCents).toBe(0);
  });
});

describe("build streaks", () => {
  test("several logs in a day add up", () => {
    const summary = summarizeStreak(
      build,
      [log("2026-09-28", 1000), log("2026-09-28", 1500)],
      "America/Phoenix",
      at("2026-09-28", 22),
    );
    expect(summary.todayState).toBe("done");
    expect(summary.current).toBe(1);
    expect(summary.run.units).toBe(2500);
    expect(summary.days[0].units).toBe(2500);
  });

  test("an unlogged previous day breaks the run until a backdated log repairs it", () => {
    const entries = [
      "2026-09-28",
      "2026-09-29",
      "2026-09-30",
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
    ].map((day) => log(day));
    const now = at("2026-10-05", 20);
    const bridged = summarizeStreak(
      build,
      [...entries, log("2026-10-05")],
      "America/Phoenix",
      now,
    );
    expect(bridged.yesterdayState).toBe("missed");
    expect(bridged.current).toBe(1);
    expect(bridged.settled).toBe(1);
    const filled = summarizeStreak(
      build,
      [...entries, log("2026-10-05"), log("2026-10-04")],
      "America/Phoenix",
      now,
    );
    expect(filled.current).toBe(8);
    expect(filled.settled).toBe(8);
    expect(crossedMilestones(bridged.settled, filled.settled)).toEqual([7]);

    const broken = summarizeStreak(
      build,
      [...entries, log("2026-10-05")],
      "America/Phoenix",
      at("2026-10-06", 8),
    );
    expect(broken.current).toBe(1);
    expect(broken.runStartDay).toBe("2026-10-05");
  });

  test("today and yesterday are both open for logs", () => {
    const summary = summarizeStreak(
      build,
      [],
      "America/Phoenix",
      at("2026-09-29", 12),
    );
    expect(
      streakActions({ ...build, status: "ACTIVE" }, summary).logDays,
    ).toEqual(["2026-09-29", "2026-09-28"]);
  });
});

test("retired streaks stay frozen as they were", () => {
  const retired = summarizeStreak(
    { ...quit, retiredAt: at("2026-09-30", 12) },
    [clean("2026-09-28"), clean("2026-09-29")],
    "America/Phoenix",
    at("2026-12-01"),
  );
  expect(retired.today).toBe("2026-09-30");
  expect(retired.current).toBe(2);
  expect(retired.days.at(-1)?.state).toBe("pending");
  expect(streakActions({ ...quit, status: "RETIRED" }, retired).needsLog).toBe(
    false,
  );
});

test("milestones, tiers, and progress", () => {
  expect(crossedMilestones(6, 7)).toEqual([7]);
  expect(crossedMilestones(7, 7)).toEqual([]);
  expect(crossedMilestones(29, 31)).toEqual([30]);
  expect(crossedMilestones(364, 731)).toEqual([365, 730]);
  expect(isStreakMilestone(730)).toBe(true);
  expect(isStreakMilestone(400)).toBe(false);
  expect(nextMilestone(0)).toBe(7);
  expect(nextMilestone(365)).toBe(730);
  expect(highestMilestone(6)).toBeNull();
  expect(highestMilestone(45)).toBe(30);
  expect(highestMilestone(800)).toBe(730);
  expect(milestoneProgress(12)).toEqual({
    previous: 7,
    next: 30,
    remaining: 18,
    fraction: 5 / 23,
  });
  expect([0, 6, 7, 29, 30, 99, 100].map(streakTier)).toEqual([
    "spark",
    "spark",
    "flame",
    "flame",
    "blaze",
    "blaze",
    "inferno",
  ]);
});

test("history groups entries by day and only undoes open days", () => {
  const entries = [
    { ...log("2026-09-28"), id: "a", note: "Morning" },
    { ...log("2026-09-30"), id: "b", note: null },
  ];
  const summary = summarizeStreak(
    build,
    entries,
    "America/Phoenix",
    at("2026-10-01", 12),
  );
  const history = streakHistory(summary, entries, { canUndo: true });
  expect(history.map((day) => [day.day, day.state])).toEqual([
    ["2026-09-30", "done"],
    ["2026-09-29", "missed"],
    ["2026-09-28", "done"],
  ]);
  expect(history[0].entries[0].canUndo).toBe(true);
  expect(history[2].entries[0].canUndo).toBe(false);
  const card = toCardSummary(summary);
  expect(card.week.map((day) => day.state)).toEqual([
    null,
    null,
    null,
    "done",
    "missed",
    "done",
    "pending",
  ]);
});

test("slips can be logged from the start of yesterday", () => {
  const now = at("2026-10-01", 12);
  expect(slipWindow(startedAt, "America/Phoenix", now).min.toISOString()).toBe(
    "2026-09-30T07:00:00.000Z",
  );
  expect(
    slipWindow(at("2026-10-01", 6), "America/Phoenix", now).min.toISOString(),
  ).toBe(at("2026-10-01", 6).toISOString());
});

test("amount inputs and formatting", () => {
  expect(parseMoneyInput("$5.5")).toBe(550);
  expect(parseMoneyInput("5")).toBe(500);
  expect(parseMoneyInput("1,250")).toBe(125000);
  expect(parseMoneyInput("")).toBeNull();
  expect(parseMoneyInput("0")).toBeUndefined();
  expect(parseMoneyInput("abc")).toBeUndefined();
  expect(parseUnitsInput("1.5")).toBe(150);
  expect(parseUnitsInput("$3")).toBeUndefined();
  expect(hundredthsToInput(150)).toBe("1.5");
  expect(hundredthsToInput(1000)).toBe("10");
  expect(hundredthsToInput(null)).toBe("");
  expect(formatStreakMoney(6000)).toBe("$60");
  expect(formatStreakMoney(650)).toBe("$6.50");
  expect(formatStreakUnits(3600, "cups")).toBe("36 cups");
  expect(formatStreakUnits(250, "miles")).toBe("2.5 miles");
  expect(formatElapsed(0)).toBe("less than a minute");
  expect(formatElapsed(61 * 60_000)).toBe("1 hour, 1 minute");
  expect(formatElapsed((2 * 1440 + 5 * 60) * 60_000)).toBe("2 days, 5 hours");
});

test("streak validation", () => {
  const base = {
    circleId: "circle",
    title: "No caffeine",
    kind: "QUIT",
    visibility: "CIRCLE",
  };
  expect(
    createStreakSchema.safeParse({
      ...base,
      dailyCostCents: 500,
      dailyUnits: 300,
      unitLabel: "cups",
    }).success,
  ).toBe(true);
  expect(
    createStreakSchema.safeParse({
      ...base,
      kind: "BUILD",
      dailyCostCents: 500,
    }).success,
  ).toBe(false);
  expect(
    createStreakSchema.safeParse({ ...base, dailyUnits: 300 }).success,
  ).toBe(false);
  expect(
    createStreakSchema.safeParse({ ...base, visibility: "SECRET" }).success,
  ).toBe(false);
  expect(
    streakEntrySchema.safeParse({
      action: "log",
      timeZone: "America/Phoenix",
      day: "2026-02-30",
    }).success,
  ).toBe(false);
  expect(
    streakEntrySchema.safeParse({
      action: "slip",
      timeZone: "America/Phoenix",
      occurredAt: "2026-10-01T15:30",
      note: "Long day",
    }).success,
  ).toBe(true);
});

describe("scheduled streaks and breaks", () => {
  test("break presets resolve around week and year boundaries", () => {
    expect(breakResumeDay("2026-10-14", "today")).toBe("2026-10-15");
    expect(breakResumeDay("2026-10-18", "week")).toBe("2026-10-19");
    expect(breakResumeDay("2026-10-19", "week")).toBe("2026-10-26");
    expect(breakResumeDay("2026-12-28", "seven-days")).toBe("2027-01-04");
    expect(breakResumeDay("2026-10-14", "manual")).toBeNull();
  });

  test("schedules require distinct real weekdays and default to every day", () => {
    const input = {
      circleId: "circle",
      title: "School",
      kind: "QUIT",
      visibility: "CIRCLE",
    };
    expect(createStreakSchema.parse(input).weekdays).toEqual([
      0, 1, 2, 3, 4, 5, 6,
    ]);
    for (const weekdays of [[], [1, 1], [-1], [7], [1.5]])
      expect(createStreakSchema.safeParse({ ...input, weekdays }).success).toBe(
        false,
      );
    expect(
      createStreakSchema.parse({ ...input, weekdays: [5, 1, 3] }).weekdays,
    ).toEqual([1, 3, 5]);
    expect(
      streakActionSchema.safeParse({ action: "pause", length: "forever" })
        .success,
    ).toBe(false);
  });
  const weekdays = {
    ...build,
    schedules: [{ fromDay: "2026-09-28", weekdays: [1, 2, 3, 4, 5] }],
  };
  const workweek = [
    "2026-09-28",
    "2026-09-29",
    "2026-09-30",
    "2026-10-01",
    "2026-10-02",
  ];

  test("weekends bridge successful days without adding counts or amounts", () => {
    const entries = [...workweek.map((day) => log(day)), log("2026-10-05")];
    const summary = summarizeStreak(
      weekdays,
      entries,
      "America/Phoenix",
      at("2026-10-05", 20),
    );
    expect(summary.current).toBe(6);
    expect(summary.settled).toBe(6);
    expect(summary.longest).toBe(6);
    expect(summary.allTime.units).toBe(6000);
    expect(
      summary.days.filter((day) => day.state === "off").map((day) => day.day),
    ).toEqual(["2026-10-03", "2026-10-04"]);
    const sunday = summarizeStreak(
      weekdays,
      entries.slice(0, 5),
      "America/Phoenix",
      at("2026-10-04"),
    );
    expect(
      streakActions({ ...weekdays, status: "ACTIVE" }, sunday),
    ).toMatchObject({ logDays: [], needsLog: false, breaksTonight: false });
  });

  test("a Friday slip remains available on Saturday without a check-in", () => {
    const streak = { ...weekdays, kind: "QUIT" as const };
    const summary = summarizeStreak(
      streak,
      workweek.slice(0, 4).map((day) => clean(day)),
      "America/Phoenix",
      at("2026-10-03"),
    );
    expect(summary.todayState).toBe("off");
    expect(
      streakActions({ ...streak, status: "ACTIVE" }, summary).canSlip,
    ).toBe(true);
    const confirmed = summarizeStreak(
      streak,
      workweek.map((day) => clean(day)),
      "America/Phoenix",
      at("2026-10-04"),
    );
    expect(confirmed.current).toBe(5);
    expect(confirmed.run.costCents).toBe(2500);
    expect(
      streakActions({ ...streak, status: "ACTIVE" }, confirmed).canSlip,
    ).toBe(false);
  });

  test("break boundaries are inclusive start and exclusive resume, even across Phoenix midnight", () => {
    const streak = {
      ...build,
      breaks: [{ startDay: "2026-09-29", resumeDay: "2026-10-05" }],
    };
    const before = summarizeStreak(
      streak,
      [log("2026-09-28")],
      "America/Phoenix",
      new Date("2026-10-05T06:59:59Z"),
    );
    expect(before.todayState).toBe("off");
    expect(before.current).toBe(1);
    const resumed = summarizeStreak(
      streak,
      [log("2026-09-28"), log("2026-10-05")],
      "America/Phoenix",
      at("2026-10-05", 20),
    );
    expect(resumed.current).toBe(2);
    expect(resumed.settled).toBe(2);
    expect(resumed.allTime.units).toBe(2000);
  });

  test("indefinite breaks preserve automatic clean days and recorded slips", () => {
    const streak = {
      ...quit,
      breaks: [{ startDay: "2026-09-30", resumeDay: null }],
    };
    const summary = summarizeStreak(
      streak,
      [clean("2026-09-28")],
      "America/Phoenix",
      at("2026-10-10"),
    );
    expect(summary.current).toBe(2);
    expect(summary.longest).toBe(2);
    expect(summary.days.find((day) => day.day === "2026-09-29")?.state).toBe(
      "done",
    );
    const slipped = summarizeStreak(
      streak,
      [slip(at("2026-09-30", 10))],
      "America/Phoenix",
      at("2026-10-10"),
    );
    expect(slipped.slips).toBe(1);
    expect(slipped.days.find((day) => day.day === "2026-09-30")?.state).toBe(
      "slipped",
    );
  });

  test("schedule revisions preserve old missed days and support later changes", () => {
    const streak = {
      ...build,
      schedules: [
        { fromDay: "2026-10-05", weekdays: [1, 2, 3, 4, 5] },
        { fromDay: "2026-10-12", weekdays: [0, 6] },
      ],
    };
    const summary = summarizeStreak(
      streak,
      workweek.map((day) => log(day)),
      "America/Phoenix",
      at("2026-10-13"),
    );
    expect(summary.days.find((day) => day.day === "2026-10-03")?.state).toBe(
      "missed",
    );
    expect(summary.days.find((day) => day.day === "2026-10-10")?.state).toBe(
      "off",
    );
    expect(summary.todayState).toBe("off");
    expect(summary.current).toBe(0);
  });

  test("retirement freezes an unfinished break", () => {
    const streak = {
      ...build,
      breaks: [{ startDay: "2026-09-29", resumeDay: "2026-10-05" }],
      retiredAt: at("2026-10-01"),
    };
    const summary = summarizeStreak(
      streak,
      [log("2026-09-28")],
      "America/Phoenix",
      at("2026-10-20"),
    );
    expect(summary.current).toBe(1);
    expect(summary.today).toBe("2026-10-01");
    expect(summary.todayState).toBe("off");
  });
});

test("Phoenix midnight resolves yesterday immediately for both streak kinds", () => {
  const before = new Date("2026-09-30T06:59:59.999Z");
  const after = new Date("2026-09-30T07:00:00.000Z");
  expect(summarizeStreak(quit, [], "America/Phoenix", before).current).toBe(1);
  expect(summarizeStreak(quit, [], "America/Phoenix", after).current).toBe(2);
  const entries = [log("2026-09-28")];
  expect(
    summarizeStreak(build, entries, "America/Phoenix", before).current,
  ).toBe(1);
  const missed = summarizeStreak(build, entries, "America/Phoenix", after);
  expect(missed.current).toBe(0);
  expect(missed.yesterdayState).toBe("missed");
  expect(
    summarizeStreak(
      build,
      [...entries, log("2026-09-29")],
      "America/Phoenix",
      after,
    ).current,
  ).toBe(2);
});
