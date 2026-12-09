import { deleteContent } from "@/lib/deletions";
import "server-only";

import { DomainError } from "@/lib/errors";
import { claimMedia } from "@/lib/media";
import { normalizeMentions } from "@/lib/mention-access";
import { assertInteractionVisible } from "@/lib/moderation";
import { notifyReplyReceived, withNotifications } from "@/lib/notifications";
import { postLabelSelect, postNoun } from "@/lib/posts";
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
        POST: "Post not found.",
        COMMITMENT: "Task not found.",
        BUCKET_ITEM: "Bucket list item not found.",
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
    let target:
      | { postId: string }
      | { commitmentId: string }
      | {
          bucketItemId: string;
        };
    let summary: string;
    if (targetType === "POST") {
      const post = await transaction.post.findFirst({
        where: { id: targetId, circleId },
        select: postLabelSelect,
      });
      if (!post) throw new DomainError("Post not found.", 404);
      target = { postId: post.id };
      summary = `replied to ${post.author.name}'s ${postNoun(post)}`;
    } else if (targetType === "COMMITMENT") {
      const task = await transaction.commitment.findFirst({
        where: { id: targetId, circleId },
        select: { id: true, title: true, user: { select: { name: true } } },
      });
      if (!task) throw new DomainError("Task not found.", 404);
      target = { commitmentId: task.id };
      summary = `replied to ${task.user.name} on “${task.title}”`;
    } else {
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
      target = { bucketItemId: item.id };
      summary = `replied to ${item.proposer?.name ?? "Deleted member"}'s bucket list idea “${item.title}”`;
    }
    const reply = await transaction.socialReply.create({
      data: { authorId, circleId, ...target, body, mediaIds },
      include: { author: { select: authorSelect } },
    });
    await transaction.activityEvent.create({
      data: {
        circleId,
        actorId: authorId,
        kind: "REPLY_POSTED",
        entityId: targetId,
        summary,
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
