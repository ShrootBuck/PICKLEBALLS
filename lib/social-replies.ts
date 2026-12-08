import { deleteContent } from "@/lib/deletions";
import "server-only";

import { DomainError } from "@/lib/errors";
import { claimMedia } from "@/lib/media";
import { normalizeMentions } from "@/lib/mention-access";
import { assertInteractionVisible } from "@/lib/moderation";
import { notifyReplyReceived, withNotifications } from "@/lib/notifications";
import { getPrisma } from "@/lib/prisma";
import { replyEditSchema, socialReplySchema } from "@/lib/schemas";
import { canEditReply } from "@/lib/task-policy";

export { replyEditWindowMs } from "@/lib/task-policy";

const authorSelect = {
  id: true,
  name: true,
  image: true,
  initials: true,
} as const;

export async function createSocialReply(
  authorId: string,
  circleId: string,
  input: unknown,
  pendingPost?: { postId: string },
) {
  const parsed = socialReplySchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("Write a reply between 1 and 500 characters.");
  }

  const { targetType, targetId, mediaIds } = parsed.data;

  return withNotifications(async (transaction, notifications) => {
    await assertInteractionVisible(
      authorId,
      circleId,
      targetType,
      targetId,
      transaction,
      {
        COMMITMENT: "Task not found.",
        CHECK_IN: "Check-in not found.",
        CHECK_IN_UPDATE: "Check-in not found.",
        PROOF: "Proof not found.",
        REVIEW: "Review not found.",
        STREAK_EVENT: "Streak post not found.",
        BUCKET_ITEM: "Bucket list item not found.",
        SCREEN_TIME: "Screen-time post not found.",
      }[targetType],
    );
    const body = await normalizeMentions(
      parsed.data.body,
      authorId,
      { circleId },
      transaction,
      500,
    );
    await claimMedia(transaction, mediaIds, authorId, circleId, pendingPost);
    if (targetType === "COMMITMENT") {
      const task = await transaction.commitment.findFirst({
        where: { id: targetId, circleId },
        select: { id: true, title: true, user: { select: { name: true } } },
      });
      if (!task) throw new DomainError("Task not found.", 404);

      const reply = await transaction.socialReply.create({
        data: {
          authorId,
          circleId,
          commitmentId: task.id,
          body,
          mediaIds,
        },
        include: { author: { select: authorSelect } },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: authorId,
          kind: "REPLY_POSTED",
          entityId: task.id,
          summary: `replied to ${task.user.name} on “${task.title}”`,
          metadata: { targetType, replyId: reply.id },
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId, circleId },
        notifications,
      );
      return reply;
    }

    if (targetType === "CHECK_IN_UPDATE") {
      const checkIn = await transaction.checkInUpdate.findFirst({
        where: { id: targetId, circleId },
        select: { id: true, user: { select: { name: true } } },
      });
      if (!checkIn) throw new DomainError("Check-in not found.", 404);

      const reply = await transaction.socialReply.create({
        data: {
          authorId,
          circleId,
          checkInUpdateId: checkIn.id,
          body,
          mediaIds,
        },
        include: { author: { select: authorSelect } },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: authorId,
          kind: "REPLY_POSTED",
          entityId: checkIn.id,
          summary: `replied to ${checkIn.user.name}'s check-in`,
          metadata: { targetType, replyId: reply.id },
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId, circleId },
        notifications,
      );
      return reply;
    }

    if (targetType === "CHECK_IN") {
      const checkIn = await transaction.checkIn.findFirst({
        where: { id: targetId, circleId },
        select: { id: true, user: { select: { name: true } } },
      });
      if (!checkIn) throw new DomainError("Check-in not found.", 404);

      const reply = await transaction.socialReply.create({
        data: {
          authorId,
          circleId,
          checkInId: checkIn.id,
          body,
          mediaIds,
        },
        include: { author: { select: authorSelect } },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: authorId,
          kind: "REPLY_POSTED",
          entityId: checkIn.id,
          summary: `replied to ${checkIn.user.name}'s check-in`,
          metadata: { targetType, replyId: reply.id },
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId, circleId },
        notifications,
      );
      return reply;
    }

    if (targetType === "PROOF") {
      const proof = await transaction.taskProof.findFirst({
        where: { id: targetId, circleId },
        select: {
          id: true,
          commitment: { select: { title: true } },
          owner: { select: { name: true } },
        },
      });
      if (!proof) throw new DomainError("Proof not found.", 404);

      const reply = await transaction.socialReply.create({
        data: {
          authorId,
          circleId,
          proofId: proof.id,
          body,
          mediaIds,
        },
        include: { author: { select: authorSelect } },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: authorId,
          kind: "REPLY_POSTED",
          entityId: proof.id,
          summary: `replied to ${proof.owner.name}'s proof for “${proof.commitment.title}”`,
          metadata: { targetType, replyId: reply.id },
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId, circleId },
        notifications,
      );
      return reply;
    }

    if (targetType === "BUCKET_ITEM") {
      const item = await transaction.bucketItem.findFirst({
        where: { id: targetId, circleId },
        select: {
          id: true,
          title: true,
          status: true,
          proposer: { select: { name: true } },
        },
      });
      if (!item) throw new DomainError("Bucket list item not found.", 404);
      if (item.status === "WITHDRAWN")
        throw new DomainError("This idea was withdrawn.", 409);

      const reply = await transaction.socialReply.create({
        data: {
          authorId,
          circleId,
          bucketItemId: item.id,
          body,
          mediaIds,
        },
        include: { author: { select: authorSelect } },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: authorId,
          kind: "REPLY_POSTED",
          entityId: item.id,
          summary: `replied to ${item.proposer?.name ?? "Deleted member"}'s bucket list idea “${item.title}”`,
          metadata: { targetType, replyId: reply.id },
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId, circleId },
        notifications,
      );
      return reply;
    }

    if (targetType === "STREAK_EVENT") {
      const event = await transaction.streakEvent.findFirst({
        where: { id: targetId, circleId, streak: { visibility: "CIRCLE" } },
        select: {
          id: true,
          user: { select: { name: true } },
          streak: { select: { title: true } },
        },
      });
      if (!event) throw new DomainError("Streak post not found.", 404);

      const reply = await transaction.socialReply.create({
        data: {
          authorId,
          circleId,
          streakEventId: event.id,
          body,
          mediaIds,
        },
        include: { author: { select: authorSelect } },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: authorId,
          kind: "REPLY_POSTED",
          entityId: event.id,
          summary: `replied to ${event.user.name}'s streak “${event.streak.title}”`,
          metadata: { targetType, replyId: reply.id },
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId, circleId },
        notifications,
      );
      return reply;
    }

    if (targetType === "SCREEN_TIME") {
      const submission = await transaction.screenTimeSubmission.findFirst({
        where: { id: targetId, circleId },
        select: { id: true, user: { select: { name: true } } },
      });
      if (!submission)
        throw new DomainError("Screen-time post not found.", 404);

      const reply = await transaction.socialReply.create({
        data: {
          authorId,
          circleId,
          screenTimeSubmissionId: submission.id,
          body,
          mediaIds,
        },
        include: { author: { select: authorSelect } },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: authorId,
          kind: "REPLY_POSTED",
          entityId: submission.id,
          summary: `replied to ${submission.user.name}'s screen time`,
          metadata: { targetType, replyId: reply.id },
        },
      });
      await notifyReplyReceived(
        { replyId: reply.id, authorId, circleId },
        notifications,
      );
      return reply;
    }

    const review = await transaction.taskProofReview.findFirst({
      where: { id: targetId, circleId },
      select: {
        id: true,
        decision: true,
        reviewer: { select: { name: true } },
        proof: {
          select: { id: true, commitment: { select: { title: true } } },
        },
      },
    });
    if (!review) throw new DomainError("Review not found.", 404);

    const reply = await transaction.socialReply.create({
      data: {
        authorId,
        circleId,
        reviewId: review.id,
        body,
        mediaIds,
      },
      include: { author: { select: authorSelect } },
    });
    await transaction.activityEvent.create({
      data: {
        circleId,
        actorId: authorId,
        kind: "REPLY_POSTED",
        entityId: review.proof.id,
        summary: `replied to ${review.reviewer?.name ?? "Deleted member"}'s ${review.decision === "CHALLENGED" ? "challenge" : "approval"} on “${review.proof.commitment.title}”`,
        metadata: { targetType, replyId: reply.id },
      },
    });
    await notifyReplyReceived(
      { replyId: reply.id, authorId, circleId },
      notifications,
    );
    return reply;
  });
}

export async function updateSocialReply(
  replyId: string,
  authorId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = replyEditSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("Write a reply between 1 and 500 characters.");
  }
  const reply = await getPrisma().socialReply.findFirst({
    where: { id: replyId, circleId },
  });
  if (!reply) throw new DomainError("Reply not found.", 404);
  if (reply.authorId !== authorId) {
    throw new DomainError("You can only edit your own replies.", 403);
  }
  if (!canEditReply(reply.createdAt, now)) {
    throw new DomainError(
      "Edit window closed. 10 minutes, then it is set in stone.",
      409,
    );
  }
  return withNotifications(async (tx, notifications) => {
    const current = await tx.socialReply.findUniqueOrThrow({
      where: { id: reply.id },
    });
    const updated = await tx.socialReply.update({
      where: { id: reply.id },
      data: {
        body: await normalizeMentions(
          parsed.data.body,
          authorId,
          { circleId },
          tx,
          500,
        ),
      },
      include: { author: { select: authorSelect } },
    });
    await notifyReplyReceived(
      { replyId: reply.id, authorId, circleId, previousBody: current.body },
      notifications,
    );
    return updated;
  });
}

export async function deleteSocialReply(
  replyId: string,
  authorId: string,
  circleId: string,
  _now = new Date(),
) {
  return deleteContent("reply", replyId, authorId, circleId);
}
