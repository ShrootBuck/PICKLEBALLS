import { expect, test } from "bun:test";
import { mutationResources, refreshesRoute } from "@/lib/realtime-resources";
import { sleepExtractionSchema, validateSleepExtraction } from "@/lib/sleep";

const day = "2026-12-19";
const apple = {
  source: "apple_health",
  metric: "time_asleep",
  period: "one_night",
  wakeDate: day,
  hours: 7,
  minutes: 5,
} as const;
const garmin = {
  ...apple,
  source: "garmin_connect",
  metric: "sleep_duration",
} as const;

test("both sources use hours and leftover minutes for one night", () => {
  expect(validateSleepExtraction(apple, day)).toBe(425);
  expect(
    validateSleepExtraction(
      { ...garmin, hours: 8, minutes: 0, wakeDate: null },
      day,
    ),
  ).toBe(480);
  expect(
    validateSleepExtraction({ ...apple, hours: 0, minutes: 45 }, day),
  ).toBe(45);
});
test("reject unrelated, ambiguous, stale or out-of-range data", () => {
  for (const change of [
    { source: "unknown" },
    { metric: "other" },
    { metric: "sleep_duration" },
    { period: "other" },
    { wakeDate: "2026-12-18" },
    { hours: null },
    { minutes: null },
    { hours: 0, minutes: 0 },
    { hours: 24, minutes: 1 },
    { hours: 1.5 },
    { minutes: 60 },
    { minutes: -1 },
  ])
    expect(() =>
      validateSleepExtraction(
        sleepExtractionSchema.parse({ ...apple, ...change }),
        day,
      ),
    ).toThrow();
});
test("sleep updates refresh only the sleep board", () => {
  const resources = mutationResources(`/api/sleep?day=${day}`);
  expect(resources).toEqual(["sleep"]);
  expect(refreshesRoute("/sleep", { type: "refresh", resources })).toBe(true);
  expect(refreshesRoute("/feed", { type: "refresh", resources })).toBe(false);
});
