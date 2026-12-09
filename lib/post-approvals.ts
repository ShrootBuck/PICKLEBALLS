import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { claimMedia } from "@/lib/media";
import { normalizeMentions } from "@/lib/mention-access";
import { assertInteractionVisible } from "@/lib/moderation";
import { notifyReplyReceived, withNotifications } from "@/lib/notifications";
import { visiblePost } from "@/lib/posts";
import { postReviewSchema } from "@/lib/schemas";
import {
  agedProofTarget,
  requiredApprovalsForCircle,
  reviewableCommitmentFilter,
  shouldMarkMissed,
} from "@/lib/task-policy";
import { serializable } from "@/lib/transaction";

// Posts other than proof auto-approve after a week without a verdict. Proof
// targets shrink by one a day instead, so tasks settle before they go stale.
export const autoApprovalDelayMs = 7 * 24 * 60 * 60 * 1000;

type ReviewablePost = {
  kind: "PROOF" | "CHECK_IN" | "STREAK" | "SCREEN_TIME";
  authorId: string;
  createdAt: Date;
  reviewStatus: "PENDING" | "APPROVED" | "CHALLENGED";
  requiredApprovals: number;
  autoApprovedAt: Date | null;
  revision: number;
  approvals: {
    reviewerId: string | null;
    revision: number;
    active: boolean;
    decision: "APPROVED" | "CHALLENGED";
  }[];
  proof?: {
    isLate: boolean;
    replacedById: string | null;
    commitment: {
      status: string;
      dueAt: Date;
      proofSubmittedAt: Date | null;
    };
  } | null;
};

// The target this post needs now. Growth never raises it.
export function approvalTarget(
  post: Pick<ReviewablePost, "kind" | "requiredApprovals" | "createdAt">,
  memberCount: number,
  now = new Date(),
) {
  const base = Math.min(
    post.requiredApprovals,
    requiredApprovalsForCircle(memberCount),
  );
  return {
    base,
    target:
      post.kind === "PROOF" ? agedProofTarget(base, post.createdAt, now) : base,
  };
}

function currentApprovals(
  post: Pick<ReviewablePost, "approvals" | "revision" | "authorId">,
) {
  return post.approvals.filter(
    (approval) =>
      approval.active &&
      approval.decision === "APPROVED" &&
      approval.revision === post.revision &&
      approval.reviewerId !== post.authorId,
  );
}

// A challenge on the current revision ends review, whatever the status says.
function challengedNow(post: Pick<ReviewablePost, "approvals" | "revision">) {
  return post.approvals.some(
    (approval) =>
      approval.decision === "CHALLENGED" && approval.revision === post.revision,
  );
}

// Proof can only be judged while its task still waits on it.
function proofClosed(post: ReviewablePost, now: Date) {
  if (post.kind !== "PROOF" || !post.proof) return false;
  const { commitment } = post.proof;
  return (
    post.proof.isLate ||
    post.proof.replacedById !== null ||
    ["CANCELLED", "MISSED", "VERIFIED"].includes(commitment.status) ||
    shouldMarkMissed(
      commitment.status,
      commitment.dueAt,
      now,
      commitment.proofSubmittedAt,
    )
  );
}

export function postReviewState(
  post: ReviewablePost,
  viewerId: string,
  memberCount: number,
  now = new Date(),
) {
  const approvals = currentApprovals(post);
  const pending = post.reviewStatus === "PENDING" && !proofClosed(post, now);
  const { target } = approvalTarget(post, memberCount, now);
  return {
    reviewStatus: post.reviewStatus,
    autoApprovedAt: post.autoApprovedAt?.toISOString() ?? null,
    requiredApprovals: pending ? target : post.requiredApprovals,
    approvalCount: approvals.length,
    approvalRevision: post.revision,
    canReview:
      pending &&
      approvals.length < target &&
      post.authorId !== viewerId &&
      !post.approvals.some(
        (approval) =>
          approval.reviewerId === viewerId &&
          approval.revision === post.revision,
      ),
  };
}

export const postReviewInclude = {
  approvals: {
    select: {
      reviewerId: true,
      revision: true,
      active: true,
      decision: true,
    },
  },
  proof: {
    select: {
      isLate: true,
      replacedById: true,
      commitment: {
        select: { status: true, dueAt: true, proofSubmittedAt: true },
      },
    },
  },
} satisfies Prisma.PostInclude;

// Posts still waiting on this viewer's verdict.
export function awaitingReviewFrom(viewerId: string) {
  return {
    reviewStatus: "PENDING",
    authorId: { not: viewerId },
    // Older revisions' approvals are deactivated; challenges end review.
    approvals: { none: { reviewerId: viewerId, active: true } },
    AND: [
      visiblePost,
      {
        OR: [
          { kind: { not: "PROOF" } },
          {
            proof: {
              is: {
                isLate: false,
                replacedById: null,
                commitment: reviewableCommitmentFilter(),
              },
            },
          },
        ],
      },
    ],
  } satisfies Prisma.PostWhereInput;
}

// Settles posts whose target is met after members leave or proof targets age.
// Run inside membership changes so reviews and departures cannot race.
export async function settlePostApprovalsInTransaction(
  tx: Prisma.TransactionClient,
  circleId: string,
  now = new Date(),
) {
  const memberCount = await tx.membership.count({ where: { circleId } });
  const needed = requiredApprovalsForCircle(memberCount);
  // Persist decreases: later growth must never raise an open task's target.
  await tx.commitment.updateMany({
    where: {
      circleId,
      status: { in: ["OPEN", "RENEGOTIATED", "AWAITING_REVIEW"] },
      OR: [{ requiredApprovals: null }, { requiredApprovals: { gt: needed } }],
    },
    data: { requiredApprovals: needed },
  });
  const posts = await tx.post.findMany({
    where: { circleId, reviewStatus: "PENDING" },
    include: {
      approvals: {
        select: {
          reviewerId: true,
          revision: true,
          active: true,
          decision: true,
        },
      },
      proof: { include: { commitment: true } },
    },
  });
  let verified = 0;
  for (const post of posts) {
    if (
      (post.kind === "PROOF" && proofClosed(post, now)) ||
      challengedNow(post)
    )
      continue;
    const { base, target } = approvalTarget(post, memberCount, now);
    const count = currentApprovals(post).length;
    if (count < target) {
      if (base < post.requiredApprovals)
        await tx.post.update({
          where: { id: post.id },
          data: { requiredApprovals: base },
        });
      continue;
    }
    await tx.post.update({
      where: { id: post.id },
      data: {
        reviewStatus: "APPROVED",
        requiredApprovals: base,
        ...(count < base && { autoApprovedAt: now }),
      },
    });
    if (post.proof) {
      await tx.commitment.update({
        where: { id: post.proof.commitmentId },
        data: { status: "VERIFIED", requiredApprovals: target },
      });
      await tx.activityEvent.create({
        data: {
          circleId,
          actorId: post.authorId,
          kind: "PROOF_APPROVED",
          entityId: post.id,
          summary: `verified proof for “${post.proof.commitment.title}” after recalculating approvals (${count}/${target})`,
        },
      });
    }
    verified++;
  }
  return { verified };
}

export function settlePostApprovals(circleId: string, now = new Date()) {
  return serializable((tx) =>
    settlePostApprovalsInTransaction(tx, circleId, now),
  );
}

// Bounded transactions let the worker drain a backlog without long locks.
export async function autoApprovePendingPosts(now = new Date()) {
  const cutoff = new Date(now.getTime() - autoApprovalDelayMs);
  let total = 0;
  for (;;) {
    const count = await serializable(async (tx) => {
      const posts = await tx.post.findMany({
        where: {
          kind: { not: "PROOF" },
          reviewStatus: "PENDING",
          reviewStartedAt: { lte: cutoff },
        },
        select: { id: true },
        take: 100,
        orderBy: { id: "asc" },
      });
      if (posts.length)
        await tx.post.updateMany({
          where: {
            id: { in: posts.map((post) => post.id) },
            reviewStatus: "PENDING",
          },
          data: { reviewStatus: "APPROVED", autoApprovedAt: now },
        });
      return posts.length;
    });
    total += count;
    if (!count) return { approved: total };
  }
}

// One verdict per member and revision. The note is posted as a comment.
export async function reviewPost(
  reviewerId: string,
  circleId: string,
  input: unknown,
  pendingPost?: { postId: string },
  now = new Date(),
) {
  const parsed = postReviewSchema.safeParse(input);
  if (!parsed.success)
    throw new DomainError(
      "Add a comment of 1 to 500 characters and refresh the post before reviewing.",
    );
  const { id, revision, decision } = parsed.data;
  try {
    const result = await withNotifications(async (tx, notifications) => {
      await assertInteractionVisible(reviewerId, circleId, "POST", id, tx);
      const post = await tx.post.findFirst({
        where: { id, circleId },
        include: {
          approvals: {
            select: {
              reviewerId: true,
              revision: true,
              active: true,
              decision: true,
            },
          },
          proof: { include: { commitment: true } },
        },
      });
      if (!post) throw new DomainError("Post not found.", 404);
      const memberCount = await tx.membership.count({ where: { circleId } });
      const member = await tx.membership.findUnique({
        where: { userId_circleId: { userId: reviewerId, circleId } },
        select: { userId: true },
      });
      if (!member)
        throw new DomainError("You are no longer in this circle.", 403);
      if (post.authorId === reviewerId)
        throw new DomainError("You cannot review your own post.", 403);
      if (post.revision !== revision)
        throw new DomainError(
          "This post changed. Refresh and review the latest version.",
          409,
        );
      if (post.reviewStatus === "CHALLENGED")
        throw new DomainError("This post has already been challenged.", 409);
      if (post.reviewStatus === "APPROVED")
        throw new DomainError("This post is already verified.", 409);
      if (post.proof?.replacedById)
        throw new DomainError(
          "This proof was replaced. Review the latest attempt.",
          409,
        );
      if (proofClosed(post, now))
        throw new DomainError(
          "This task did not receive proof before its submission deadline.",
          409,
        );
      if (
        post.approvals.some(
          (approval) =>
            approval.reviewerId === reviewerId &&
            approval.revision === post.revision,
        )
      )
        throw new DomainError("You already reviewed this post.", 409);
      const { base, target } = approvalTarget(post, memberCount, now);
      const earlier = currentApprovals(post).length;
      if (earlier >= target) {
        // An aged target was already met. Settle it instead of adding a vote.
        await settlePostApprovalsInTransaction(tx, circleId, now);
        return null;
      }
      const note = await normalizeMentions(
        parsed.data.note,
        reviewerId,
        { circleId },
        tx,
        500,
      );
      const challenged = decision === "CHALLENGED";
      await tx.postApproval.create({
        data: {
          postId: id,
          reviewerId,
          revision,
          note,
          decision,
          active: !challenged,
          createdAt: now,
        },
      });
      const approvalCount = earlier + (challenged ? 0 : 1);
      const reviewStatus = challenged
        ? ("CHALLENGED" as const)
        : approvalCount >= target
          ? ("APPROVED" as const)
          : ("PENDING" as const);
      await tx.post.update({
        where: { id },
        data: {
          requiredApprovals: base,
          reviewStatus,
          ...(reviewStatus === "APPROVED" &&
            approvalCount < base && { autoApprovedAt: now }),
        },
      });
      await claimMedia(
        tx,
        parsed.data.mediaIds,
        reviewerId,
        circleId,
        pendingPost,
      );
      const reply = await tx.socialReply.create({
        data: {
          circleId,
          authorId: reviewerId,
          postId: id,
          body: note,
          reviewDecision: decision,
          mediaIds: parsed.data.mediaIds,
          createdAt: now,
        },
      });
      if (post.proof) {
        const { commitment } = post.proof;
        if (challenged)
          await tx.commitment.update({
            where: { id: commitment.id },
            data: { status: "OPEN", requiredApprovals: base },
          });
        else if (reviewStatus === "APPROVED")
          await tx.commitment.update({
            where: { id: commitment.id },
            data: { status: "VERIFIED", requiredApprovals: target },
          });
        else if (commitment.requiredApprovals !== base)
          await tx.commitment.update({
            where: { id: commitment.id },
            data: { requiredApprovals: base },
          });
        await tx.activityEvent.create({
          data: {
            circleId,
            actorId: reviewerId,
            kind: challenged ? "PROOF_CHALLENGED" : "PROOF_APPROVED",
            entityId: id,
            summary: challenged
              ? `challenged proof for “${commitment.title}”`
              : reviewStatus === "APPROVED"
                ? `approved proof for “${commitment.title}” (${approvalCount}/${target})`
                : `approved proof for “${commitment.title}” (${approvalCount}/${target}); needs ${target - approvalCount} more`,
          },
        });
      }
      await notifyReplyReceived(
        { replyId: reply.id, authorId: reviewerId, circleId },
        notifications,
      );
      return {
        replyId: reply.id,
        canReview: false,
        reviewStatus,
        approvalCount,
        requiredApprovals: target,
      };
    });
    if (!result) throw new DomainError("This post already has a verdict.", 409);
    return result;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new DomainError("You already reviewed this post.", 409);
    throw error;
  }
}
