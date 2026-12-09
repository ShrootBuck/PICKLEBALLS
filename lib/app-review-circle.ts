import "server-only";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { removeCircleMember } from "@/lib/circles";
import {
  createInviteToken,
  hashInviteToken,
  inviteLifetimeMs,
} from "@/lib/invites";
import { createPost } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";
import { reviewPeerPrefix } from "@/lib/review-peer";
import { taskDeadline } from "@/lib/task-policy";
import { dateKey, requireDateKey } from "@/lib/time";

// Operator command only. Each invocation creates a new, unrelated private circle.
export async function provisionReviewCircle() {
  const id = randomUUID();
  const circleId = `app-review-circle-${id}`;
  const peerId = reviewPeerPrefix + id;
  const token = createInviteToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + inviteLifetimeMs);
  const zone = "America/Phoenix";
  const image = await readFile(resolve("mobile/assets/rose-glass.jpg"));
  const { width, height } = await sharp(image).metadata();
  if (!width || !height)
    throw new Error("Missing sample proof image dimensions.");

  const db = getPrisma();
  await db.$transaction(async (tx) => {
    await tx.user.create({
      data: {
        id: peerId,
        email: `${id}@app-review.invalid`,
        emailVerified: false,
        name: "Riley (sample peer)",
        initials: "RS",
      },
    });
    await tx.circle.create({
      data: {
        id: circleId,
        slug: circleId,
        name: "Sunday Studio · App Review",
        timeZone: zone,
        memberships: { create: { userId: peerId, role: "OWNER" } },
      },
    });
    const commitment = await tx.commitment.create({
      data: {
        userId: peerId,
        circleId,
        title: "Finish the pink glass study",
        day: requireDateKey(dateKey(zone, now)),
        dueAt: taskDeadline(now),
        requiredApprovals: 1,
        proofSubmittedAt: now,
        status: "AWAITING_REVIEW",
      },
    });
    // The reviewer joins later, so the proof waits for their verdict.
    const post = await createPost(tx, {
      kind: "PROOF",
      circleId,
      authorId: peerId,
      body: "I finished the lighting pass on the glass render.",
      createdAt: now,
      requiredApprovals: 1,
    });
    await tx.taskProof.create({
      data: {
        id: post.id,
        commitmentId: commitment.id,
        isLate: false,
        image: {
          create: {
            data: image,
            mimeType: "image/jpeg",
            width,
            height,
            sizeBytes: image.length,
          },
        },
      },
    });
    await tx.invite.create({
      data: {
        id: `app-review-invite-${id}`,
        circleId,
        createdById: peerId,
        tokenHash: hashInviteToken(token),
        expiresAt,
        role: "MEMBER",
      },
    });
  });
  return { id, token, expiresAt, circleId, peerId };
}

export async function revokeReviewAccess(id: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      id,
    )
  )
    throw new Error("Use the review ID from the provisioning command.");
  const circleId = `app-review-circle-${id}`;
  const peerId = reviewPeerPrefix + id;
  const match = await getPrisma().invite.update({
    where: {
      id: `app-review-invite-${id}`,
      circleId,
      createdById: peerId,
    },
    data: { revokedAt: new Date(), claimNonce: null, claimExpiresAt: null },
    select: { usedById: true },
  });
  if (match.usedById)
    await removeCircleMember(match.usedById, circleId, peerId);
}
