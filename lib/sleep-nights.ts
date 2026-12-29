import {
  type SleepNight,
  type SleepSegment,
  type SleepSession,
  stages,
} from "./sleep";
import { dateKey } from "./time";

export type Sample = SleepSegment & { timeZone: string };
const gap = 90 * 60_000;

// Multiple sources (and in-bed/unspecified envelopes) can cover the same instant.
// Partition at sample boundaries. Prefer explicit stages over generic records,
// then the most recently started sample, with deterministic tie-breaking.
function partition(samples: Sample[]) {
  const edges = samples.flatMap((s) => [
    { at: s.start, add: true, s },
    { at: s.end, add: false, s },
  ]);
  edges.sort((a, b) => a.at - b.at || Number(a.add) - Number(b.add));
  const active = new Set<Sample>();
  const parts: Sample[] = [];
  let cursor = 0;
  function priority(s: Sample) {
    return s.stage === "inBed" ? 0 : s.stage === "asleep" ? 1 : 2;
  }
  for (const { at, add, s } of edges) {
    if (at > cursor && active.size) {
      const chosen = [...active].sort(
        (a, b) =>
          priority(b) - priority(a) ||
          b.start - a.start ||
          stages.indexOf(a.stage) - stages.indexOf(b.stage) ||
          a.timeZone.localeCompare(b.timeZone),
      )[0];
      const last = parts.at(-1);
      if (
        last?.stage === chosen.stage &&
        last.end === cursor &&
        last.timeZone === chosen.timeZone
      )
        last.end = at;
      else parts.push({ ...chosen, start: cursor, end: at });
    }
    if (add) active.add(s);
    else active.delete(s);
    cursor = at;
  }
  return parts;
}

export function sleepNights(samples: Sample[], completedBefore = Infinity) {
  const days = new Map<string, SleepNight>();
  let current: SleepSession | undefined;
  function finish() {
    if (!current?.asleep || current.end > completedBefore) return;
    const day = dateKey(current.timeZone, new Date(current.end));
    const night = days.get(day) ?? {
      day,
      asleep: 0,
      sessions: [] as SleepSession[],
    };
    night.sessions.push(current);
    night.asleep += current.asleep;
    days.set(day, night);
  }
  for (const { start, end, stage, timeZone } of partition(samples)) {
    if (
      !current ||
      start - current.end >= gap ||
      end - current.start > 24 * 3600_000
    ) {
      finish();
      current = { start, end, timeZone, asleep: 0, segments: [] };
    }
    current.end = end;
    current.timeZone = timeZone;
    if (stage !== "awake" && stage !== "inBed") current.asleep += end - start;
    current.segments.push({ start, end, stage });
  }
  finish();
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}

// HealthKit has no "night finished" event. Never publish the newest session
// while more stages can still arrive within the same grouping interval.
export const completedSleepCutoff = (now: number) => now - gap;
