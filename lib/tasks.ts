import "server-only";

import { randomUUID } from "node:crypto";
import { circleTimeZone } from "@/lib/circle-time";
import { DomainError } from "@/lib/errors";
import { sanitizeImage } from "@/lib/image";
import { claimMedia } from "@/lib/media";
import { mediaIdsSchema } from "@/lib/media-policy";
import { normalizeMentions } from "@/lib/mention-access";
import type { MoodCheckInInput } from "@/lib/mood";
import { postHref } from "@/lib/navigation";
import {
  notifyMentions,
  notifyProofSubmitted,
  withNotifications,
} from "@/lib/notifications";
import { settlePostApprovals } from "@/lib/post-approvals";
import { createPost } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";
import { putMedia } from "@/lib/r2";
import { scheduleRecurringTasks } from "@/lib/recurring-tasks";
import {
  commitmentInputSchema,
  createCommitmentInputSchema,
} from "@/lib/schemas";
import {
  canEditTask,
  canSubmitProof,
  isLateProof,
  pendingRequiredApprovals,
  requiredApprovalsForCircle,
  shouldMarkMissed,
  taskDeadline,
} from "@/lib/task-policy";
import { dateKey, dayDueAt, requireDateKey } from "@/lib/time";
import { serializable } from "@/lib/transaction";

export { DomainError };

export async function reconcileMissedTasks(circleId: string, now = new Date()) {
  // The hourly pass also adds today's repeating tasks for members who have
  // not opened the app, so a skipped day still counts.
  await scheduleRecurringTasks(circleId, now);
  // Settles posts whose target after aging or membership changes is already met.
  await settlePostApprovals(circleId, now);
  const candidates = await getPrisma().commitment.findMany({
    where: {
      circleId,
      dueAt: { lte: now },
      status: { in: ["OPEN", "RENEGOTIATED"] },
      proofSubmittedAt: null,
    },
    orderBy: { dueAt: "asc" },
    take: 25,
    select: {
      id: true,
      userId: true,
      title: true,
      status: true,
      dueAt: true,
    },
  });
  if (candidates.length === 0)
    return {
      count: 0,
      hasMore: false,
      missed: [] as Array<{ id: string; userId: string; title: string }>,
    };
  return serializable(async (transaction) => {
    let count = 0;
    const missed: Array<{ id: string; userId: string; title: string }> = [];
    for (const task of candidates) {
      // Single source of truth for the miss rule (also unit-tested).
      if (!shouldMarkMissed(task.status, task.dueAt, now)) continue;
      const updated = await transaction.commitment.updateMany({
        where: {
          id: task.id,
          dueAt: { lte: now },
          status: { in: ["OPEN", "RENEGOTIATED"] },
          proofSubmittedAt: null,
        },
        data: { status: "MISSED" },
      });
      if (updated.count === 0) continue;
      count += 1;
      missed.push({ id: task.id, userId: task.userId, title: task.title });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: task.userId,
          kind: "TASK_MISSED",
          entityId: task.id,
          summary: `missed “${task.title}”: no proof submitted by the deadline`,
        },
      });
    }
    return { count, missed, hasMore: candidates.length === 25 };
  });
}

export async function createCommitment(
  userId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = createCommitmentInputSchema.safeParse(input);
  if (!parsed.success) {
    const invalidDate = parsed.error.issues.some(
      (issue) => issue.path[0] === "dueDay",
    );
    throw new DomainError(
      invalidDate
        ? "Enter a valid due date in YYYY-MM-DD format."
        : "Fix the task fields.",
    );
  }
  if (parsed.data.circleId && parsed.data.circleId !== circleId)
    throw new DomainError("Your circle changed. Refresh and try again.", 409);

  return serializable(async (transaction) => {
    const zone = await circleTimeZone(circleId, transaction);
    const today = dateKey(zone, now);
    const dayKey = parsed.data.dueDay ?? today;
    const dueAt = parsed.data.dueDay
      ? dayDueAt(dayKey, zone)
      : taskDeadline(now);
    if (!dueAt || dayKey < today || dueAt <= now)
      throw new DomainError("Choose today or a future due date.");
    const day = requireDateKey(dayKey);
    const task = await transaction.commitment.create({
      data: {
        userId,
        circleId,
        day,
        title: parsed.data.title,
        dueAt,
        requiredApprovals: requiredApprovalsForCircle(
          await transaction.membership.count({ where: { circleId } }),
        ),
        createdAt: now,
      },
    });
    await transaction.activityEvent.create({
      data: {
        circleId,
        actorId: userId,
        kind: "TASK_CREATED",
        entityId: task.id,
        summary: `set “${task.title}” for ${dayKey}`,
      },
    });
    return task;
  });
}

export async function updateCommitment(
  taskId: string,
  userId: string,
  circleId: string,
  input: unknown,
  now = new Date(),
) {
  const parsed = commitmentInputSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("Fix the task fields.");

  return serializable(async (transaction) => {
    const current = await transaction.commitment.findFirst({
      where: { id: taskId, userId, circleId },
      include: { _count: { select: { proofs: true } } },
    });
    if (!current) throw new DomainError("Task not found.", 404);
    if (current.status === "CANCELLED" || !canEditTask(current.dueAt, now)) {
      throw new DomainError(
        "The task deadline passed; the edit window is closed.",
        409,
      );
    }
    // No-op edit: same text in, no shame badge out.
    if (current.title === parsed.data.title) {
      return { task: current, changed: false };
    }

    const processing = await transaction.pendingProof.count({
      where: { commitmentId: taskId, proofId: null, dismissed: false },
    });
    if (
      current.proofSubmittedAt ||
      current._count.proofs > 0 ||
      processing > 0
    ) {
      throw new DomainError(
        "This task already has proof. Its promise stays fixed so reviews remain honest.",
        409,
      );
    }

    const task = await transaction.commitment.update({
      where: { id: current.id },
      data: {
        title: parsed.data.title,
        status: "RENEGOTIATED",
      },
    });
    await transaction.activityEvent.create({
      data: {
        circleId,
        actorId: userId,
        kind: "TASK_RENEGOTIATED",
        entityId: task.id,
        summary: `renegotiated “${task.title}” before its deadline`,
      },
    });
    return { task, changed: true };
  });
}

export async function submitProof(
  taskId: string,
  userId: string,
  circleId: string,
  file: File | string[],
  ownerNote: string | null,
  now = new Date(),
  pendingProofId?: string,
) {
  const mediaIds = Array.isArray(file) ? file : [];
  if (
    Array.isArray(file) &&
    (!file.length || !mediaIdsSchema.safeParse(file).success)
  )
    throw new DomainError("Attach a photo or video.");
  const image = file instanceof File ? await sanitizeImage(file) : null;
  const objectKey = image ? `proofs/${randomUUID()}` : null;
  if (image && objectKey) await putMedia(objectKey, image.data, image.mimeType);

  return withNotifications(async (transaction, notifications) => {
    const normalizedOwnerNote = ownerNote
      ? await normalizeMentions(
          ownerNote,
          userId,
          { circleId },
          transaction,
          500,
        )
      : null;
    if (pendingProofId) {
      const pending = await transaction.pendingProof.findFirst({
        where: {
          id: pendingProofId,
          ownerId: userId,
          circleId,
          commitmentId: taskId,
          dismissed: false,
        },
      });
      if (!pending) throw new DomainError("Pending proof not found.", 404);
      const membership = await transaction.membership.findUnique({
        where: { userId_circleId: { userId, circleId } },
      });
      if (!membership)
        throw new DomainError(
          "You are no longer a member of this circle.",
          403,
        );
      if (pending.proofId) {
        await notifyProofSubmitted(
          { proofId: pending.proofId, actorId: userId, circleId },
          notifications,
        );
        const { proof, ...post } = await transaction.post.findUniqueOrThrow({
          where: { id: pending.proofId },
          include: { proof: true },
        });
        return {
          ...post,
          commitmentId: proof?.commitmentId ?? taskId,
          isLate: proof?.isLate ?? false,
        };
      }
    }
    const otherPending = await transaction.pendingProof.findFirst({
      where: {
        commitmentId: taskId,
        proofId: null,
        dismissed: false,
        ...(pendingProofId ? { id: { not: pendingProofId } } : {}),
      },
    });
    if (otherPending)
      throw new DomainError("This task already has proof processing.", 409);
    const task = await transaction.commitment.findFirst({
      where: { id: taskId, userId, circleId },
      include: {
        proofs: {
          where: { replacedById: null },
          orderBy: { post: { createdAt: "desc" } },
          take: 1,
          include: { post: { select: { reviewStatus: true } } },
        },
      },
    });
    if (!task) throw new DomainError("Task not found.", 404);
    if (normalizedOwnerNote && normalizedOwnerNote.length > 500)
      throw new DomainError("Keep the proof note under 500 characters.");
    if (!canSubmitProof(task, now)) {
      throw new DomainError(
        "The submission window is closed. Missed tasks cannot receive new or replacement proof.",
        409,
      );
    }
    const currentProof = task.proofs[0];
    if (currentProof && currentProof.post.reviewStatus !== "CHALLENGED") {
      throw new DomainError(
        "This task already has proof waiting on a verdict.",
        409,
      );
    }

    const memberCount = await transaction.membership.count({
      where: { circleId },
    });
    const needed = pendingRequiredApprovals(
      task.requiredApprovals,
      memberCount,
    );
    const isLate = !task.proofSubmittedAt && isLateProof(task.dueAt, now);
    const post = await createPost(transaction, {
      kind: "PROOF",
      circleId,
      authorId: userId,
      body: normalizedOwnerNote,
      mediaIds,
      createdAt: pendingProofId ? new Date() : now,
      requiredApprovals: needed,
    });
    await transaction.taskProof.create({
      data: {
        id: post.id,
        commitmentId: task.id,
        isLate,
        ...(image && objectKey
          ? { image: { create: { ...image, data: null, objectKey } } }
          : {}),
      },
    });
    const proof = { ...post, commitmentId: task.id, isLate };
    await claimMedia(transaction, mediaIds, userId, circleId, pendingProofId);
    if (pendingProofId)
      await transaction.pendingProof.update({
        where: { id: pendingProofId },
        data: { proofId: proof.id, error: null },
      });
    if (currentProof) {
      await transaction.taskProof.update({
        where: { id: currentProof.id },
        data: { replacedById: proof.id },
      });
    }
    await transaction.commitment.update({
      where: { id: task.id },
      data: {
        requiredApprovals: needed,
        proofSubmittedAt: task.proofSubmittedAt ?? now,
        status: "AWAITING_REVIEW",
      },
    });
    await notifyProofSubmitted(
      { proofId: proof.id, actorId: userId, circleId },
      notifications,
    );
    if (needed === 0) {
      // Solo circle: no peers to review, so the proof verifies on post.
      await transaction.commitment.update({
        where: { id: task.id },
        data: { status: "VERIFIED" },
      });
      await transaction.activityEvent.create({
        data: {
          circleId,
          actorId: userId,
          kind: "PROOF_APPROVED",
          entityId: proof.id,
          summary: `verified proof for “${task.title}” (solo circle)`,
        },
      });
      return proof;
    }
    await transaction.activityEvent.create({
      data: {
        circleId,
        actorId: userId,
        kind: "PROOF_SUBMITTED",
        entityId: proof.id,
        summary: `${currentProof ? "replaced" : "submitted"} proof for “${task.title}”${proof.isLate ? ", late" : ""}`,
      },
    });
    return proof;
  });
}

// Solo circles have nobody to review proof, so a photo only slows the owner
// down. Serializable isolation rechecks the member count if someone joins.
export async function completeSoloTask(
  taskId: string,
  userId: string,
  circleId: string,
  now = new Date(),
) {
  return serializable(async (transaction) => {
    const memberCount = await transaction.membership.count({
      where: { circleId },
    });
    if (memberCount !== 1)
      throw new DomainError(
        "Your circle has other members now. Post proof so they can review it.",
        409,
      );
    const task = await transaction.commitment.findFirst({
      where: { id: taskId, userId, circleId },
      select: {
        id: true,
        title: true,
        status: true,
        dueAt: true,
        proofSubmittedAt: true,
      },
    });
    if (!task) throw new DomainError("Task not found.", 404);
    if (task.status === "VERIFIED") return task;
    const processing = await transaction.pendingProof.count({
      where: { commitmentId: taskId, proofId: null, dismissed: false },
    });
    if (task.proofSubmittedAt || processing > 0 || !canSubmitProof(task, now))
      throw new DomainError(
        task.proofSubmittedAt || processing > 0
          ? "This task already has proof."
          : "The deadline passed, so this task can no longer be marked done.",
        409,
      );
    const updated = await transaction.commitment.update({
      where: { id: task.id },
      data: { status: "VERIFIED", requiredApprovals: 0 },
      select: { id: true, title: true, status: true },
    });
    await transaction.activityEvent.create({
      data: {
        circleId,
        actorId: userId,
        kind: "PROOF_APPROVED",
        entityId: task.id,
        summary: `marked “${task.title}” done (solo circle)`,
      },
    });
    return updated;
  });
}

export { requiredApprovalsForCircle };

export async function setCheckIn(
  userId: string,
  circleId: string,
  signal: "YAY" | "NAY",
  blocker?: string,
  now = new Date(),
  wellbeing?: MoodCheckInInput,
  pendingPost?: { postId: string },
) {
  const mood = wellbeing ?? null;
  const cleanBlocker = blocker?.trim() ? blocker.trim().slice(0, 500) : null;
  const result = await withNotifications(async (transaction, notifications) => {
    const blockerText = cleanBlocker
      ? await normalizeMentions(
          cleanBlocker,
          userId,
          { circleId },
          transaction,
          500,
        )
      : null;
    const journal = mood?.journal
      ? await normalizeMentions(
          mood.journal.trim(),
          userId,
          { circleId },
          transaction,
          5000,
        )
      : null;
    const day = requireDateKey(
      dateKey(await circleTimeZone(circleId, transaction), now),
    );
    await claimMedia(
      transaction,
      mood?.mediaIds ?? [],
      userId,
      circleId,
      pendingPost,
    );
    const checkIn = await transaction.checkIn.upsert({
      where: { userId_circleId_day: { userId, circleId, day } },
      update: { signal, blocker: blockerText },
      create: { userId, circleId, day, signal, blocker: blockerText },
    });
    // Each check-in is its own post. The daily row keeps the member's status.
    const post = await createPost(transaction, {
      kind: "CHECK_IN",
      circleId,
      authorId: userId,
      body: journal ?? blockerText,
      mediaIds: mood?.mediaIds ?? [],
      createdAt: now,
    });
    const update = await transaction.checkInUpdate.create({
      data: {
        id: post.id,
        checkInId: checkIn.id,
        day,
        signal,
        ...(mood
          ? {
              valence: mood.valence,
              feelings: mood.feelings,
              impacts: mood.impacts,
              prompt: (mood.journal.trim() && mood.prompt) || null,
            }
          : {}),
      },
    });
    await transaction.activityEvent.create({
      data: {
        circleId,
        actorId: userId,
        kind: "CHECK_IN_SET",
        entityId: checkIn.id,
        summary: mood ? "shared a mood check-in" : "checked in",
        metadata: { updateId: update.id, signal },
      },
    });
    await notifyMentions(
      {
        actorId: userId,
        circleId,
        body: journal ?? blockerText ?? "",
        sourceKey: `check-in:${update.id}`,
        entityId: update.id,
        url: postHref(circleId, "check-in", update.id),
        contextLabel: "a check-in",
      },
      notifications,
    );
    return {
      checkIn,
      update: { ...update, journal: post.body, createdAt: post.createdAt },
    };
  });
  return result;
}
