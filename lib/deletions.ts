import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { revokeAppleAccess } from "@/lib/apple-revocation";
import {
  deleteMediaRows,
  deleteSupportAttachments,
  queueObjectDeletion,
  queueReplyMedia,
} from "@/lib/deletion-storage";
import { touchReplies } from "@/lib/direct-messages";
import { DomainError } from "@/lib/errors";
import { settlePostApprovalsInTransaction } from "@/lib/post-approvals";
import { requirePersonalAccount } from "@/lib/review-peer";
import { serializable } from "@/lib/transaction";

export async function deletionMembership(
  tx: Prisma.TransactionClient,
  userId: string,
  circleId: string,
) {
  const member = await tx.membership.findUnique({
    where: { userId_circleId: { userId, circleId } },
  });
  if (!member) throw new DomainError("You are no longer in this circle.", 403);
  return member;
}

// Removes everything stored for these posts outside their rows: attachments,
// comment attachments, legacy proof images, activity and notifications.
async function postFiles(
  tx: Prisma.TransactionClient,
  where: Prisma.PostWhereInput,
) {
  const posts = await tx.post.findMany({
    where,
    select: {
      id: true,
      mediaIds: true,
      proof: { select: { image: { select: { objectKey: true } } } },
    },
  });
  const ids = posts.map((p) => p.id);
  await tx.activityEvent.deleteMany({ where: { entityId: { in: ids } } });
  await tx.notification.deleteMany({ where: { entityId: { in: ids } } });
  await deleteMediaRows(tx, { id: { in: posts.flatMap((p) => p.mediaIds) } });
  await queueReplyMedia(tx, { postId: { in: ids } });
  for (const post of posts)
    if (post.proof?.image?.objectKey)
      await queueObjectDeletion(tx, post.proof.image.objectKey);
}

// Removes a task's proof attempts and anything still processing.
async function removeTaskProof(tx: Prisma.TransactionClient, taskId: string) {
  await postFiles(tx, { proof: { is: { commitmentId: taskId } } });
  const pending = await tx.pendingProof.findMany({
    where: { commitmentId: taskId },
  });
  await deleteMediaRows(tx, {
    id: { in: pending.flatMap((p) => p.mediaIds) },
  });
  await tx.pendingProof.deleteMany({ where: { commitmentId: taskId } });
  await tx.post.deleteMany({
    where: { proof: { is: { commitmentId: taskId } } },
  });
}

export type DeletableContent = "reply" | "post" | "bucket-item" | "task";
export async function deleteContent(
  kind: DeletableContent,
  id: string,
  userId: string,
  circleId: string,
) {
  return serializable(
    async (tx) => {
      const member = await deletionMembership(tx, userId, circleId);
      if (kind === "reply") {
        const reply = await tx.socialReply.findFirst({
          where: { id, authorId: userId, circleId },
        });
        if (!reply) throw new DomainError("Reply not found.", 404);
        await deleteMediaRows(tx, { id: { in: reply.mediaIds } });
        await tx.socialReply.delete({ where: { id } });
        await tx.notification.deleteMany({
          where: { circleId, data: { path: ["replyId"], equals: id } },
        });
      } else if (kind === "post") {
        const post = await tx.post.findFirst({
          where: { id, authorId: userId, circleId },
          include: {
            proof: { include: { commitment: true } },
            checkIn: true,
            screenTime: true,
          },
        });
        if (!post || post.kind === "STREAK")
          throw new DomainError("Post not found.", 404);
        if (post.proof) {
          // Keep the result and timing of a verified commitment. Unreviewed
          // evidence cannot earn new approvals after it has been removed.
          const task = post.proof.commitment;
          await removeTaskProof(tx, task.id);
          if (task.status === "AWAITING_REVIEW")
            await tx.commitment.update({
              where: { id: task.id },
              data: { status: "OPEN" },
            });
        } else if (post.checkIn) {
          const { checkInId } = post.checkIn;
          await postFiles(tx, { id });
          await tx.post.delete({ where: { id } });
          const latest = await tx.checkInUpdate.findFirst({
            where: { checkInId },
            orderBy: [{ post: { createdAt: "desc" } }, { id: "desc" }],
            include: { post: { select: { body: true } } },
          });
          if (latest)
            await tx.checkIn.update({
              where: { id: checkInId },
              data: { signal: latest.signal, blocker: latest.post.body },
            });
          else await tx.checkIn.delete({ where: { id: checkInId } });
        } else if (post.screenTime) {
          await postFiles(tx, { id });
          // Every screenshot read for that week goes with the post.
          const readings = await tx.screenTimeReading.findMany({
            where: {
              userId,
              circleId,
              weekStart: post.screenTime.weekStart,
            },
          });
          await deleteMediaRows(tx, {
            id: { in: readings.map((r) => r.mediaId) },
          });
          await tx.screenTimeReading.deleteMany({
            where: { id: { in: readings.map((r) => r.id) } },
          });
          await tx.post.deleteMany({ where: { id } });
        }
      } else if (kind === "task") {
        const task = await tx.commitment.findFirst({
          where: { id, userId, circleId },
        });
        if (!task) throw new DomainError("Task not found.", 404);
        if (task.status === "VERIFIED" || task.status === "MISSED")
          throw new DomainError(
            "Completed and missed results stay in your history. You can still remove their proof.",
            409,
          );
        if (
          !task.proofSubmittedAt &&
          task.dueAt <= new Date() &&
          task.status !== "CANCELLED"
        )
          throw new DomainError(
            "The deadline passed. A missed commitment cannot be cancelled.",
            409,
          );
        await removeTaskProof(tx, id);
        await tx.commitment.update({
          where: { id },
          data: { status: "CANCELLED" },
        });
      } else {
        const item = await tx.bucketItem.findFirst({ where: { id, circleId } });
        if (!item || (member.role !== "OWNER" && item.proposerId !== userId))
          throw new DomainError("Idea not found.", 404);
        await queueReplyMedia(tx, { bucketItemId: id });
        await tx.bucketItem.delete({ where: { id } });
      }
      // Activity summaries and notifications may contain the removed text.
      await tx.activityEvent.deleteMany({ where: { circleId, entityId: id } });
      await tx.notification.deleteMany({ where: { circleId, entityId: id } });
      return { id };
    },
    { timeout: 60_000 },
  );
}

async function circleFiles(tx: Prisma.TransactionClient, circleId: string) {
  await postFiles(tx, { circleId });
  await deleteMediaRows(tx, {
    OR: [{ circleId }, { directConversation: { circleId } }],
  });
  await tx.pendingProof.deleteMany({ where: { circleId } });
}

export async function changeCircleLifecycle(
  userId: string,
  circleId: string,
  action: "leave" | "transfer" | "delete",
  confirmation?: string,
  successorId?: string,
) {
  requirePersonalAccount(userId);
  return serializable(
    async (tx) => {
      const member = await deletionMembership(tx, userId, circleId);
      const circle = await tx.circle.findUniqueOrThrow({
        where: { id: circleId },
      });
      if (action === "leave") {
        if (member.role === "OWNER")
          throw new DomainError(
            "Transfer ownership or delete the circle before leaving.",
            409,
          );
        await tx.membership.delete({
          where: { userId_circleId: { userId, circleId } },
        });
        // Rejoining later must not quietly restart old repeating tasks.
        await tx.recurringTask.deleteMany({ where: { userId, circleId } });
        await tx.notification.deleteMany({
          where: { recipientId: userId, circleId },
        });
        await settlePostApprovalsInTransaction(tx, circleId);
      } else {
        if (member.role !== "OWNER")
          throw new DomainError("Only the circle owner can do this.", 403);
        if (action === "transfer") {
          if (!successorId || successorId === userId)
            throw new DomainError("Choose another current member.");
          await deletionMembership(tx, successorId, circleId);
          await tx.membership.update({
            where: { userId_circleId: { userId: successorId, circleId } },
            data: { role: "OWNER" },
          });
          await tx.membership.update({
            where: { userId_circleId: { userId, circleId } },
            data: { role: "MEMBER" },
          });
          // Previously issued owner invites must not restore the former owner.
          await tx.invite.updateMany({
            where: { circleId, role: "OWNER", usedAt: null },
            data: { revokedAt: new Date() },
          });
        } else {
          if (confirmation !== circle.name)
            throw new DomainError("Type the circle name to confirm deletion.");
          await circleFiles(tx, circleId);
          await tx.circle.delete({ where: { id: circleId } });
        }
      }
      return { id: circleId };
    },
    { timeout: 60_000 },
  );
}

export async function deleteOwnAccount(
  userId: string,
  sessionId: string,
  confirmation: string,
  now = new Date(),
) {
  requirePersonalAccount(userId);
  if (confirmation !== "DELETE")
    throw new DomainError("Type DELETE to confirm account deletion.");
  return serializable(
    async (tx) => {
      const session = await tx.session.findFirst({
        where: { id: sessionId, userId, expiresAt: { gt: now } },
      });
      if (!session) throw new DomainError("Sign in first.", 401);
      if (now.getTime() - session.createdAt.getTime() >= 10 * 60_000)
        throw new DomainError(
          "Sign in again, then return here to delete your account.",
          403,
        );
      const owned = await tx.membership.findMany({
        where: { userId, role: "OWNER" },
        include: { circle: true },
      });
      if (owned.length)
        throw new DomainError(
          `Transfer ownership or delete these circles first: ${owned.map((m) => m.circle.name).join(", ")}.`,
          409,
        );
      // The database retains anonymous shared attribution through nullable FKs.
      // Decisions stay counted, but personal review text is erased.
      await tx.postApproval.updateMany({
        where: { reviewerId: userId },
        data: { note: "" },
      });
      await postFiles(tx, { authorId: userId });
      // Include other people's attachments on posts that cascade with this account.
      await queueReplyMedia(tx, {
        OR: [{ authorId: userId }, { commitment: { userId } }],
      });
      // Conversations cascade with either account, including the other sender's files.
      await deleteMediaRows(tx, {
        OR: [
          { ownerId: userId },
          {
            directConversation: {
              OR: [{ userAId: userId }, { userBId: userId }],
            },
          },
        ],
      });
      // Keep the shared conversation and other members' messages. Tombstones
      // let connected clients remove this account's content through revisions.
      const groupMessages = await tx.directMessage.findMany({
        where: {
          conversation: { circleId: { not: null } },
          OR: [
            { senderId: userId },
            { reactions: { some: { userId } } },
            { poll: { options: { some: { votes: { some: { userId } } } } } },
          ],
        },
        select: { id: true, conversationId: true, senderId: true },
      });
      for (const message of groupMessages) {
        if (message.senderId === userId)
          await tx.messagePoll.deleteMany({ where: { messageId: message.id } });
        else
          await tx.messagePollVote.deleteMany({
            where: { userId, option: { pollId: message.id } },
          });
        const conversation = await tx.directConversation.update({
          where: { id: message.conversationId },
          data: { revision: { increment: 1 } },
        });
        await tx.directReaction.deleteMany({
          where: {
            messageId: message.id,
            ...(message.senderId === userId ? {} : { userId }),
          },
        });
        await tx.directMessage.update({
          where: { id: message.id },
          data: {
            ...(message.senderId === userId
              ? { body: "", mediaIds: [], deletedAt: new Date() }
              : {}),
            revision: conversation.revision,
          },
        });
        if (message.senderId === userId)
          await touchReplies(tx, message.conversationId, message.id);
      }
      await tx.pendingProof.deleteMany({ where: { ownerId: userId } });
      await tx.invite.updateMany({
        where: { usedById: userId },
        data: { label: null },
      });
      await tx.rateLimit.deleteMany({
        where: { key: { startsWith: "app:", endsWith: `:${userId}` } },
      });
      await deleteSupportAttachments(tx, {
        OR: [{ ownerId: userId }, { message: { thread: { userId } } }],
      });
      const memberships = await tx.membership.findMany({
        where: { userId },
        select: { circleId: true },
      });
      // Prisma cascades account rows, bypassing Better Auth's unlink hook.
      const appleAccounts = await tx.account.findMany({
        where: { userId, providerId: "apple" },
        select: { refreshToken: true, accessToken: true },
      });
      for (const account of appleAccounts) await revokeAppleAccess(account);
      await tx.user.delete({ where: { id: userId } });
      for (const { circleId } of memberships)
        await settlePostApprovalsInTransaction(tx, circleId);
      return { deleted: true };
    },
    { timeout: 60_000 },
  );
}
