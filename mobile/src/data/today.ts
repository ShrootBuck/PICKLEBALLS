import type { SocialTask, TaskStatus } from "../../../lib/social-types";
import { isCurrentDayTask } from "../../../lib/task-policy";
import { browserTimeZone } from "../../../lib/time";

const rank: Record<TaskStatus, number> = {
  OPEN: 0,
  RENEGOTIATED: 0,
  AWAITING_REVIEW: 1,
  VERIFIED: 2,
  MISSED: 3,
  CANCELLED: 3,
};

const states = {
  OPEN: { label: "Open", tick: "open", tone: "outline" },
  AWAITING_REVIEW: { label: "In review", tick: "review", tone: "accent" },
  VERIFIED: { label: "Verified", tick: "done", tone: "success" },
  MISSED: { label: "Missed", tick: "missed", tone: "danger" },
  RENEGOTIATED: { label: "Revised", tick: "open", tone: "outline" },
  CANCELLED: { label: "Cancelled", tick: "off", tone: "neutral" },
  CHALLENGED: { label: "Challenged", tick: "challenged", tone: "danger" },
} as const;

export function taskState(task: SocialTask) {
  if (task.proof?.reviewStatus === "CHALLENGED" && rank[task.status] < 2)
    return states.CHALLENGED;
  return states[task.status];
}

export function taskDue(task: SocialTask, timeZone?: string) {
  const local = browserTimeZone();
  // Hermes may omit the hour and minute from formatToParts on iOS.
  const label = new Date(task.dueAt).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timeZone ?? local,
  });
  return timeZone && timeZone !== local
    ? `${label} · ${timeZone.replaceAll("_", " ")}`
    : label;
}

/** Earlier reviews stay reachable without counting toward today's progress. */
export function todayPlan(tasks: SocialTask[], day: string, now = new Date()) {
  const ordered: SocialTask[] = [];
  const unresolved: SocialTask[] = [];
  for (const task of tasks) {
    (isCurrentDayTask(task, day, now) ? ordered : unresolved).push(task);
  }
  ordered.sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      Date.parse(a.dueAt) - Date.parse(b.dueAt),
  );
  const verified = ordered.filter((t) => t.status === "VERIFIED").length;
  const pending = ordered.filter((t) => t.status === "AWAITING_REVIEW").length;
  const open = ordered.filter((t) => rank[t.status] === 0).length;
  const total = ordered.filter((t) => t.status !== "CANCELLED").length;
  return { ordered, unresolved, verified, pending, open, total };
}
