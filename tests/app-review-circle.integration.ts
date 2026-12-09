import { afterAll, expect, mock, test } from "bun:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use the disposable integration runner.");
mock.module("server-only", () => ({}));
const { provisionReviewCircle, revokeReviewAccess } = await import(
  "@/lib/app-review-circle"
);
const { getPrisma } = await import("@/lib/prisma");
const { reserveInvite, redeemReservedInvite } = await import("@/lib/invites");
const { reviewPost } = await import("@/lib/post-approvals");
const db = getPrisma();
afterAll(async () => {
  await db.$disconnect();
});

test("one reviewer can join and review the sample; revocation only removes this circle's access", async () => {
  const demo = await provisionReviewCircle();
  const other = await provisionReviewCircle();
  const reviewerId = `reviewer-${randomUUID()}`;
  try {
    await db.user.create({
      data: {
        id: reviewerId,
        name: "Reviewer",
        email: `${reviewerId}@example.invalid`,
      },
    });
    expect(await db.account.count({ where: { userId: demo.peerId } })).toBe(0);
    expect(await db.session.count({ where: { userId: demo.peerId } })).toBe(0);
    const claim = await reserveInvite(demo.token);
    assert.ok(claim);
    await redeemReservedInvite(claim.inviteId, claim.claimNonce, reviewerId);
    expect(await reserveInvite(demo.token)).toBeNull();
    expect(
      await db.membership.count({
        where: { userId: reviewerId, circleId: other.circleId },
      }),
    ).toBe(0);
    const proof = await db.taskProof.findFirstOrThrow({
      where: { post: { circleId: demo.circleId } },
      include: { image: true },
    });
    expect(proof.image?.sizeBytes).toBeGreaterThan(1024);
    await reviewPost(reviewerId, demo.circleId, {
      id: proof.id,
      revision: 0,
      decision: "APPROVED",
      note: "I can see the lighting study.",
      mediaIds: [],
    });
    expect(
      (
        await db.commitment.findUniqueOrThrow({
          where: { id: proof.commitmentId },
        })
      ).status,
    ).toBe("VERIFIED");
    await revokeReviewAccess(demo.id);
    expect(
      await db.membership.count({
        where: { circleId: demo.circleId, userId: reviewerId },
      }),
    ).toBe(0);
    expect(await db.user.count({ where: { id: reviewerId } })).toBe(1);
    await revokeReviewAccess(other.id);
    expect(await reserveInvite(other.token)).toBeNull();
  } finally {
    await db.circle.deleteMany({
      where: { id: { in: [demo.circleId, other.circleId] } },
    });
    await db.user.deleteMany({
      where: { id: { in: [demo.peerId, other.peerId, reviewerId] } },
    });
  }
});
