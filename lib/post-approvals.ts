import "server-only";

import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { claimMedia } from "@/lib/media";
import { mediaIdsSchema } from "@/lib/media-policy";
import { normalizeMentions } from "@/lib/mention-access";
import { assertInteractionVisible } from "@/lib/moderation";
import { notifyReplyReceived, withNotifications } from "@/lib/notifications";
import { pendingRequiredApprovals } from "@/lib/task-policy";

const approvalSchema = z.object({
  kind: z.enum(["check-in", "screen-time", "streak"]),
  id: z.string().min(1).max(100),
  revision: z.number().int().nonnegative(),
  note: z.string().trim().min(1).max(500),
  decision: z.enum(["APPROVED", "CHALLENGED"]),
  mediaIds: mediaIdsSchema.default([]),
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
    challenged: boolean;
    autoApprovedAt: Date | null;
    revision: number;
    approvals: { reviewerId: string | null }[];
  } | null,
  viewerId: string,
) {
  if (!state) throw new Error("Missing post approval state. Apply migrations.");
  return {
    reviewStatus: state.challenged
      ? ("CHALLENGED" as const)
      : state.approved
        ? ("APPROVED" as const)
        : ("PENDING" as const),
    autoApprovedAt: state.autoApprovedAt?.toISOString() ?? null,
    requiredApprovals: state.requiredApprovals,
    approvalCount: state.approvals.length,
    approvalRevision: state.revision,
    canReview:
      !state.approved &&
      !state.challenged &&
      state.ownerId !== viewerId &&
      !state.approvals.some((approval) => approval.reviewerId === viewerId),
  };
}

export function pendingPostApprovalFilter(viewerId: string) {
  return {
    approved: false,
    challenged: false,
    ownerId: { not: viewerId },
    approvals: { none: { reviewerId: viewerId, active: true } },
  };
}

// Preserve the existing approval endpoint for open sessions. Challenges use a
// separate endpoint so an older server cannot silently interpret them as approvals.
export function approvePost(
  reviewerId: string,
  circleId: string,
  input: unknown,
) {
  const approval = approvalSchema.omit({ decision: true }).safeParse(input);
  return reviewPost(
    reviewerId,
    circleId,
    approval.success ? { ...approval.data, decision: "APPROVED" } : input,
  );
}

export async function reviewPost(
  reviewerId: string,
  circleId: string,
  input: unknown,
) {
  const parsed = approvalSchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError(
      "Add a comment of 1 to 500 characters and refresh the post before reviewing.",
    );
  const { kind, id, revision, decision } = parsed.data;
  const field = {
    "check-in": "checkInUpdateId",
    "screen-time": "screenTimeSubmissionId",
    streak: "streakEventId",
  }[kind];
  try {
    return await withNotifications(async (tx, notifications) => {
      await assertInteractionVisible(
        reviewerId,
        circleId,
        {
          "check-in": "CHECK_IN_UPDATE",
          streak: "STREAK_EVENT",
          "screen-time": "SCREEN_TIME",
        }[kind],
        id,
        tx,
      );
      const note = await normalizeMentions(
        parsed.data.note,
        reviewerId,
        { circleId },
        tx,
        parsed.data.decision === "CHALLENGED" ? 488 : 500,
      );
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
        throw new DomainError("You cannot review your own post.", 403);
      if (state.revision !== revision)
        throw new DomainError(
          "This post changed. Refresh and review the latest version.",
          409,
        );
      if (state.challenged)
        throw new DomainError("This post has already been challenged.", 409);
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
      const challenged = decision === "CHALLENGED";
      await tx.postApproval.create({
        // Challenge records stay in history but never count as active approvals,
        // including for older readers during a rolling deployment.
        data: {
          stateId: state.id,
          reviewerId,
          revision,
          note,
          decision,
          active: !challenged,
        },
      });
      const approvalCount = state.approvals.length + (challenged ? 0 : 1);
      const approved = !challenged && approvalCount >= requiredApprovals;
      await tx.postApprovalState.update({
        where: { id: state.id },
        data: { requiredApprovals, approved, challenged },
      });
      await claimMedia(tx, parsed.data.mediaIds, reviewerId, circleId);
      const reply = await tx.socialReply.create({
        data: {
          circleId,
          authorId: reviewerId,
          [field]: id,
          body: challenged ? `Challenged: ${note}` : note,
          reviewDecision: decision,
          mediaIds: parsed.data.mediaIds,
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId: reviewerId, circleId },
        notifications,
      );
      return {
        canReview: false,
        reviewStatus: challenged
          ? ("CHALLENGED" as const)
          : approved
            ? ("APPROVED" as const)
            : ("PENDING" as const),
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
