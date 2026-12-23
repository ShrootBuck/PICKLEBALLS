import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import sharp from "sharp";
import { removeCircleMember } from "@/lib/circles";
import {
  createInviteToken,
  hashInviteToken,
  inviteLifetimeMs,
} from "@/lib/invites";
import { createPost } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";
import {
  reviewIssuer,
  reviewMemberPrefix,
  reviewPeerPrefix,
} from "@/lib/review-peer";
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

// Operator-only. The password leaves this function once and cannot be read
// from the database. Re-issuing requires an explicit revoke first.
export async function issueReviewLogin(id: string) {
  const userId = reviewMemberPrefix + id;
  const circleId = `app-review-circle-${id}`;
  const username = `review-${id.replaceAll("-", "").slice(0, 12)}`;
  const password = randomBytes(24).toString("base64url");
  const hash = await hashPassword(password);
  await getPrisma().$transaction(async (tx) => {
    const owner = await tx.membership.findFirst({
      where: { userId: reviewPeerPrefix + id, circleId, role: "OWNER" },
      select: { userId: true },
    });
    if (!owner) throw new Error("Expected an isolated App Review circle.");
    const member = await tx.user.upsert({
      where: { id: userId },
      create: {
        id: userId,
        name: "Demo member",
        initials: "DM",
        email: `member-${id}@app-review.invalid`,
        memberships: { create: { circleId, role: "MEMBER" } },
      },
      update: {},
      select: { memberships: true, accounts: { select: { id: true } } },
    });
    if (
      member.memberships.length !== 1 ||
      member.memberships[0].circleId !== circleId ||
      member.memberships[0].role !== "MEMBER" ||
      member.accounts.length
    )
      throw new Error("Expected an isolated demo member without a login.");
    await tx.account.create({
      data: {
        id: randomUUID(),
        userId,
        issuer: reviewIssuer,
        accountId: username,
        providerId: "app-review",
        password: hash,
      },
    });
  });
  return { username, password };
}

export async function revokeReviewLogin(id: string) {
  const userId = reviewMemberPrefix + id;
  return getPrisma().$transaction(async (tx) => {
    const removed = await tx.account.deleteMany({
      where: { userId, issuer: reviewIssuer, providerId: "app-review" },
    });
    if (removed.count !== 1)
      throw new Error("No active demo login for this ID.");
    await tx.session.deleteMany({ where: { userId } });
  });
}
