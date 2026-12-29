import { expect, test } from "bun:test";
import { duration } from "@/lib/sleep";
import {
  completedSleepCutoff,
  type Sample,
  sleepNights,
} from "@/lib/sleep-nights";

const start = Date.parse("2026-03-08T04:00:00Z");
const hour = 3600_000;
const interval = (
  from: number,
  to: number,
  stage: Sample["stage"],
): Sample => ({
  start: start + hour * from,
  end: start + hour * to,
  stage,
  timeZone: "America/New_York",
});
test("overlap, duplicate trackers, DST and awake time never inflate sleep", () => {
  const rows = [
    interval(0, 8, "inBed"),
    interval(1, 8, "asleep"),
    interval(1, 8, "asleep"),
    interval(2, 3, "deep"),
    interval(3, 4, "awake"),
    interval(4, 6, "rem"),
    interval(6, 7, "core"),
  ];
  const [night] = sleepNights(rows);
  expect(night.day).toBe("2026-03-08");
  expect(night.asleep).toBe(6 * hour);
  expect(night.sessions[0].segments.map((s) => s.stage)).toEqual([
    "inBed",
    "asleep",
    "deep",
    "awake",
    "rem",
    "core",
    "asleep",
  ]);
  expect(sleepNights(rows.reverse())).toEqual([night]);
});
test("a midnight crossing, gaps and a nap remain on the correct local wake date", () => {
  const rows = [
    interval(0, 2, "core"),
    interval(2.25, 7, "rem"),
    interval(14, 14.5, "asleep"),
  ];
  const [night] = sleepNights(rows);
  expect(night.sessions.length).toBe(2);
  expect(duration(night.asleep)).toBe("7h 15m");
  expect(sleepNights(rows, completedSleepCutoff(start + 8 * hour))).toEqual([]);
  expect(
    sleepNights(rows, completedSleepCutoff(start + 15 * hour))[0].sessions
      .length,
  ).toBe(1);
  expect(
    sleepNights([interval(0, 1, "inBed"), interval(1, 2, "awake")]),
  ).toEqual([]);
});
