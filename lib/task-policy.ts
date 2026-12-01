import type { Prisma } from "@/generated/prisma/client";

export function taskDeadline(createdAt: Date) {
  return new Date(createdAt.getTime() + 24 * 60 * 60 * 1000);
}

// Visibility only: inactive challenges stay resolvable in history.
export function currentTaskFilter(now = new Date()) {
  const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const recent = { createdAt: { gt: cutoff } };
  return {
    status: { notIn: ["MISSED" as const, "CANCELLED" as const] },
    OR: [
      { dueAt: { gt: now } },
      {
        proofSubmittedAt: { not: null },
        status: {
          in: [
            "OPEN" as const,
            "RENEGOTIATED" as const,
            "AWAITING_REVIEW" as const,
          ],
        },
        OR: [
          {
            proofs: {
              none: { replacedById: null, reviewStatus: "CHALLENGED" },
            },
          },
          { replies: { some: recent } },
          {
            proofs: {
              some: {
                replacedById: null,
                OR: [
                  { replies: { some: recent } },
                  {
                    reviews: {
                      some: {
                        OR: [
                          { decision: "CHALLENGED", ...recent },
                          { replies: { some: recent } },
                        ],
                      },
                    },
                  },
                ],
              },
            },
          },
        ],
      },
    ],
  } satisfies Prisma.CommitmentWhereInput;
}

// Yesterday's unfinished work keeps its full submission window across midnight.
export function isCurrentDayTask(
  task: { day: string; dueAt: string },
  day: string,
  now = new Date(),
) {
  return task.day === day || new Date(task.dueAt) > now;
}

export function reviewableCommitmentFilter() {
  return {
    status: {
      notIn: ["MISSED" as const, "VERIFIED" as const, "CANCELLED" as const],
    },
  };
}

// Everyone else in the circle signs off. Database triggers mirror this for
// check-ins, screen time and streak posts. Solo circles verify on post.
export function requiredApprovalsForCircle(circleSize: number) {
  return Math.max(0, circleSize - 1);
}

export function pendingRequiredApprovals(
  requiredApprovals: number | null,
  circleSize: number,
) {
  const current = requiredApprovalsForCircle(circleSize);
  return Math.min(requiredApprovals ?? current, current);
}

export function canEditTask(dueAt: Date, now = new Date()) {
  return now < dueAt;
}

export function isLateProof(dueAt: Date, submittedAt = new Date()) {
  return submittedAt > dueAt;
}

export const replyEditWindowMs = 10 * 60 * 1000;

export function canEditReply(createdAt: Date, now = new Date()) {
  return now.getTime() - createdAt.getTime() <= replyEditWindowMs;
}

export function shouldMarkMissed(
  status: string,
  dueAt: Date,
  now = new Date(),
  proofSubmittedAt: Date | string | null = null,
) {
  return (
    !proofSubmittedAt &&
    ["OPEN", "RENEGOTIATED"].includes(status) &&
    dueAt <= now
  );
}

export function agedProofTarget(
  base: number,
  submittedAt: Date,
  now = new Date(),
) {
  const days = Math.max(
    0,
    Math.floor((now.getTime() - submittedAt.getTime()) / 86_400_000),
  );
  return Math.max(0, base - days);
}

export function proofApprovalProgress(
  ownerId: string,
  memberIds: string[],
  reviews: { id?: string; reviewerId: string | null; decision: string }[],
  requiredApprovals?: number | null,
) {
  const peers = new Set(memberIds.filter((id) => id !== ownerId));
  const approved = new Set(
    reviews
      .filter(
        (review) =>
          review.decision === "APPROVED" &&
          review.reviewerId !== ownerId &&
          (requiredApprovals != null ||
            (review.reviewerId != null && peers.has(review.reviewerId))),
      )
      .map(
        (review, index) => review.reviewerId ?? review.id ?? `deleted-${index}`,
      ),
  );
  return {
    approvalCount: approved.size,
    requiredApprovals:
      requiredApprovals ?? requiredApprovalsForCircle(new Set(memberIds).size),
  };
}

export function canSubmitProof(
  task: { dueAt: Date; proofSubmittedAt?: Date | null; status: string },
  now = new Date(),
) {
  return (
    task.status !== "CANCELLED" &&
    task.status !== "MISSED" &&
    task.status !== "VERIFIED" &&
    (canEditTask(task.dueAt, now) || !!task.proofSubmittedAt)
  );
}
