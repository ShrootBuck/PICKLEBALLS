import type { SocialTask, TaskStatus } from "../../../lib/social-types";

const rank: Record<TaskStatus, number> = {
  OPEN: 0,
  RENEGOTIATED: 0,
  AWAITING_REVIEW: 1,
  VERIFIED: 2,
  MISSED: 3,
  CANCELLED: 3,
};

/** Keep the next actionable deadline first without reordering the shared cache. */
export function todayPlan(tasks: SocialTask[]) {
  const ordered = [...tasks].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      Date.parse(a.dueAt) - Date.parse(b.dueAt),
  );
  const verified = tasks.filter((t) => t.status === "VERIFIED").length;
  const pending = tasks.filter((t) => t.status === "AWAITING_REVIEW").length;
  const open = tasks.filter((t) => rank[t.status] === 0).length;
  const total = tasks.filter((t) => t.status !== "CANCELLED").length;
  return { ordered, verified, pending, open, total };
}
