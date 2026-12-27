import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { extractScreenTime } from "@/lib/ai";
import { circleTimeZone } from "@/lib/circle-time";
import { DomainError } from "@/lib/errors";
import { claimMedia } from "@/lib/media";
import { createPost } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";
import { getMediaBytes } from "@/lib/r2";
import {
  latestScreenTimeWeek,
  validateScreenTimeExtraction,
} from "@/lib/screen-time";
import { requiredApprovalsForCircle } from "@/lib/task-policy";
import { requireDateKey } from "@/lib/time";
import { serializable } from "@/lib/transaction";

export async function readScreenTime(
  userId: string,
  circleId: string,
  mediaId: string,
  requestedWeek: string,
  caption?: string,
) {
  const expectedWeek = latestScreenTimeWeek(await circleTimeZone(circleId));
  if (requestedWeek !== expectedWeek)
    throw new DomainError(
      "A new reporting week has opened. Reload and upload the dates shown.",
      409,
    );
  const prisma = getPrisma();
  // A lost response can be retried without another AI call or media claim.
  const existing = await prisma.screenTimeReading.findFirst({
    where: {
      mediaId,
      userId,
      circleId,
      weekStart: requireDateKey(expectedWeek),
    },
  });
  if (existing) return existing;
  const media = await prisma.mediaUpload.findFirst({
    where: {
      id: mediaId,
      ownerId: userId,
      circleId,
      ready: true,
      claimed: false,
    },
  });
  if (!media?.mimeType.startsWith("image/"))
    throw new DomainError("Choose one available screenshot, not a video.");
  const data = await getMediaBytes(media.objectKey);
  let raw: Awaited<ReturnType<typeof extractScreenTime>>;
  try {
    raw = await extractScreenTime(userId, circleId, {
      data,
      mimeType: media.mimeType,
    });
  } catch (error) {
    // Provider errors can contain image bodies; never pass them to the API logger.
    if (error instanceof Error && error.message === "AI_RATE_LIMIT")
      throw new DomainError("Too many AI reads. Try again in an hour.", 429);
    throw new DomainError(
      "The screenshot reader is unavailable. Your existing submission is safe; try again shortly.",
      503,
    );
  }
  const values = validateScreenTimeExtraction(raw);
  return serializable(async (tx) => {
    const existing = await tx.screenTimeReading.findFirst({
      where: { mediaId, userId, circleId },
    });
    if (existing) return existing;
    await claimMedia(tx, [mediaId], userId, circleId);
    if (
      expectedWeek !== latestScreenTimeWeek(await circleTimeZone(circleId, tx))
    )
      throw new DomainError(
        "A new reporting week has opened. Reload and upload last week’s screenshot.",
        409,
      );
    const reading = await tx.screenTimeReading.create({
      data: {
        userId,
        circleId,
        mediaId,
        weekStart: requireDateKey(expectedWeek),
        ...values,
      },
    });
    await publishScreenTime(tx, userId, circleId, reading, caption);
    return reading;
  });
}

// One post per member and week. A new screenshot replaces the reading and
// starts a new revision, which restarts review.
export async function publishScreenTime(
  tx: Prisma.TransactionClient,
  userId: string,
  circleId: string,
  reading: { id: string; mediaId: string; weekStart: Date },
  caption?: string,
) {
  const { weekStart } = reading;
  const existing = await tx.screenTimeSubmission.findUnique({
    where: { userId_circleId_weekStart: { userId, circleId, weekStart } },
  });
  if (!existing) {
    const post = await createPost(tx, {
      kind: "SCREEN_TIME",
      circleId,
      authorId: userId,
      body: caption,
      mediaIds: [reading.mediaId],
    });
    return tx.screenTimeSubmission.create({
      data: { id: post.id, userId, circleId, weekStart, readingId: reading.id },
    });
  }
  if (existing.readingId === reading.id) return existing;
  const memberCount = await tx.membership.count({ where: { circleId } });
  const post = await tx.post.findUniqueOrThrow({ where: { id: existing.id } });
  await tx.post.update({
    where: { id: existing.id },
    data: {
      body: caption ?? post.body,
      mediaIds: [reading.mediaId],
      revision: { increment: 1 },
      requiredApprovals: Math.min(
        post.requiredApprovals,
        requiredApprovalsForCircle(memberCount),
      ),
    },
  });
  await tx.postApproval.updateMany({
    where: { postId: existing.id, active: true },
    data: { active: false },
  });
  return tx.screenTimeSubmission.update({
    where: { id: existing.id },
    data: { readingId: reading.id },
  });
}

export async function confirmScreenTime(
  userId: string,
  circleId: string,
  readingId: string,
) {
  return serializable(async (tx) => {
    const weekStart = requireDateKey(
      latestScreenTimeWeek(await circleTimeZone(circleId, tx)),
    );
    const reading = await tx.screenTimeReading.findFirst({
      where: { id: readingId, userId, circleId, weekStart },
    });
    if (!reading)
      throw new DomainError(
        "That read is unavailable or its reporting week has closed. Upload the dates shown.",
        409,
      );
    // Values are taken from the server's validated read, never the request body.
    return publishScreenTime(tx, userId, circleId, reading);
  });
}
