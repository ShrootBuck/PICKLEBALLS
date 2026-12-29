// Browser and native views consume the same chronological, non-overlapping segments.
export const stages = [
  "awake",
  "rem",
  "core",
  "deep",
  "asleep",
  "inBed",
] as const;
export type Stage = (typeof stages)[number];
export const stageLabel: Record<Stage, string> = {
  awake: "Awake",
  rem: "REM",
  core: "Core",
  deep: "Deep",
  asleep: "Asleep",
  inBed: "In bed",
};
export const stageColor: Record<Stage, string> = {
  awake: "#fc906b",
  rem: "#53d7cd",
  core: "#549cf9",
  deep: "#9282ee",
  asleep: "#87ade3",
  inBed: "#88909f",
};
export type SleepSegment = { start: number; end: number; stage: Stage };
export type SleepSession = {
  start: number;
  end: number;
  timeZone: string;
  asleep: number;
  segments: SleepSegment[];
};
export type SleepNight = {
  day: string;
  asleep: number;
  sessions: SleepSession[];
};
export type SleepMember = {
  id: string;
  name: string;
  initials: string;
  image: string | null;
  nights: SleepNight[];
};
export type SleepBoard = {
  day: string;
  today: string;
  circleId: string;
  circleName: string;
  viewerId: string;
  members: SleepMember[];
  sharing: boolean;
  publisher: boolean;
  publishing: boolean;
  connected: boolean;
  connectionId: string | null;
  importing: boolean;
  syncedAt: string | null;
  demo: boolean;
};
export type SleepAudience = "circle" | "website";
export const circleDisclosure =
  "Your full Apple Health sleep history and future updates, including exact times, naps, awake periods and stages, will be visible to current and future members of this circle. Stop sharing to remove this circle’s access. Turning off the last destination deletes the synced copy.";
export const siteDisclosure =
  "Anyone visiting zaydkrunz.com/sleep will see your completed sleep history, exact times, naps and stages. New nights publish automatically. This is independent of circle sharing. Turning off the last destination deletes the synced copy.";
export function sleepTime(ms: number, timeZone: string) {
  return new Date(ms).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
}
export function sleepDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
export function duration(ms: number) {
  const minutes = Math.round(ms / 60000);
  if (!minutes && ms > 0) return "<1m";
  return minutes < 60
    ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
export function stageTotals(session: SleepSession) {
  return stages.flatMap((stage) => {
    const ms = session.segments.reduce(
      (sum, s) => sum + (s.stage === stage ? s.end - s.start : 0),
      0,
    );
    return ms ? [{ stage, ms }] : [];
  });
}
export function mainSleep(night: SleepNight) {
  return night.sessions.reduce((a, b) => (b.asleep > a.asleep ? b : a));
}
