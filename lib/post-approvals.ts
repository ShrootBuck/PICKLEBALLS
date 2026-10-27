import "server-only";

import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { notifyReplyReceived, withNotifications } from "@/lib/notifications";
import { pendingRequiredApprovals } from "@/lib/task-policy";

const approvalSchema = z.object({
  kind: z.enum(["check-in", "screen-time", "streak"]),
  id: z.string().min(1).max(100),
  revision: z.number().int().nonnegative(),
  note: z.string().trim().min(1).max(500),
});

export const postApprovalInclude = {
  approvals: {
    where: { active: true },
    select: { reviewerId: true },
  },
} as const;

export function postApprovalSummary(
  state: {
    ownerId: string;
    requiredApprovals: number;
    approved: boolean;
    revision: number;
    approvals: { reviewerId: string | null }[];
  } | null,
  viewerId: string,
) {
  if (!state) throw new Error("Missing post approval state. Apply migrations.");
  return {
    reviewStatus: state.approved ? ("APPROVED" as const) : ("PENDING" as const),
    requiredApprovals: state.requiredApprovals,
    approvalCount: state.approvals.length,
    approvalRevision: state.revision,
    canReview:
      !state.approved &&
      state.ownerId !== viewerId &&
      !state.approvals.some((approval) => approval.reviewerId === viewerId),
  };
}

export function pendingPostApprovalFilter(viewerId: string) {
  return {
    approved: false,
    ownerId: { not: viewerId },
    approvals: { none: { reviewerId: viewerId, active: true } },
  };
}

export async function approvePost(
  reviewerId: string,
  circleId: string,
  input: unknown,
) {
  const parsed = approvalSchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError(
      "Add a comment of 1 to 500 characters and refresh the post before approving.",
    );
  const { kind, id, revision, note } = parsed.data;
  const field = {
    "check-in": "checkInUpdateId",
    "screen-time": "screenTimeSubmissionId",
    streak: "streakEventId",
  }[kind];
  try {
    return await withNotifications(async (tx, notifications) => {
      const state = await tx.postApprovalState.findFirst({
        where: { circleId, [field]: id },
        include: {
          ...postApprovalInclude,
          streakEvent: { select: { streak: { select: { visibility: true } } } },
        },
      });
      if (
        !state ||
        (state.streakEvent && state.streakEvent.streak.visibility !== "CIRCLE")
      )
        throw new DomainError("Post not found.", 404);
      const members = await tx.membership.findMany({
        where: { circleId },
        select: { userId: true },
      });
      if (!members.some((member) => member.userId === reviewerId))
        throw new DomainError("You are no longer in this circle.", 403);
      if (state.ownerId === reviewerId)
        throw new DomainError("You cannot approve your own post.", 403);
      if (state.revision !== revision)
        throw new DomainError(
          "This post changed. Refresh and review the latest version.",
          409,
        );
      if (state.approved)
        throw new DomainError("This post is already verified.", 409);
      if (
        state.approvals.some((approval) => approval.reviewerId === reviewerId)
      )
        throw new DomainError("You already approved this post.", 409);
      const requiredApprovals = pendingRequiredApprovals(
        state.requiredApprovals,
        members.length,
      );
      await tx.postApproval.create({
        data: { stateId: state.id, reviewerId, revision, note },
      });
      const approvalCount = state.approvals.length + 1;
      const approved = approvalCount >= requiredApprovals;
      await tx.postApprovalState.update({
        where: { id: state.id },
        data: { requiredApprovals, approved },
      });
      const reply = await tx.socialReply.create({
        data: { circleId, authorId: reviewerId, [field]: id, body: note },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId: reviewerId, circleId },
        notifications,
      );
      return {
        canReview: false,
        reviewStatus: approved ? ("APPROVED" as const) : ("PENDING" as const),
        approvalCount,
        requiredApprovals,
      };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new DomainError("You already approved this post.", 409);
    throw error;
  }
}
