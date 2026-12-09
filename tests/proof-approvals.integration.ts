import { afterAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error(
    "Run with bun run test:integration using disposable Postgres.",
  );
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { settlePostApprovals: reconcileProofApprovals, reviewPost } =
  await import("@/lib/post-approvals");
const { removeCircleMember } = await import("@/lib/circles");
const { changeCircleLifecycle, deleteOwnAccount } = await import(
  "@/lib/deletions"
);
const { reconcileMissedTasks, submitProof } = await import("@/lib/tasks");
function reviewProof(
  id: string,
  reviewerId: string,
  circleId: string,
  input: { decision: "APPROVED" | "CHALLENGED"; note: string },
  now?: Date,
) {
  return reviewPost(
    reviewerId,
    circleId,
    { id, revision: 0, ...input },
    undefined,
    now,
  );
}
const db = getPrisma();
afterAll(() => db.$disconnect());

async function fixture(size = 6) {
  const users = Array.from({ length: size }, () => randomUUID());
  await db.user.createMany({
    data: users.map((id) => ({ id, name: id, email: `${id}@example.invalid` })),
  });
  const circle = await db.circle.create({
    data: { name: "Adaptive approvals", slug: randomUUID() },
  });
  await db.membership.createMany({
    data: users.map((userId, index) => ({
      userId,
      circleId: circle.id,
      role: index === 0 ? "OWNER" : "MEMBER",
    })),
  });
  return { users, circleId: circle.id };
}

async function evidence(f: Awaited<ReturnType<typeof fixture>>, approvals = 3) {
  const task = await db.commitment.create({
    data: {
      userId: f.users[0],
      circleId: f.circleId,
      title: "Old pending proof",
      day: new Date(),
      dueAt: new Date(Date.now() - 86_400_000),
      proofSubmittedAt: new Date(Date.now() - 172_800_000),
      status: "AWAITING_REVIEW",
      requiredApprovals: 4,
    },
  });
  const proof = await db.post.create({
    data: {
      kind: "PROOF",
      authorId: f.users[0],
      circleId: f.circleId,
      requiredApprovals: 4,
      proof: { create: { commitmentId: task.id, isLate: false } },
      approvals: {
        create: f.users.slice(1, approvals + 1).map((reviewerId) => ({
          reviewerId,
          revision: 0,
          note: "",
        })),
      },
    },
  });
  return { task, proof };
}

async function state(id: string) {
  const post = await db.post.findUniqueOrThrow({
    where: { id },
    include: { proof: { include: { commitment: true } } },
  });
  return [
    post.reviewStatus,
    post.proof?.commitment.status,
    post.proof?.commitment.requiredApprovals,
  ];
}

test("scheduled repair lowers four to three in a four-person circle, preserves verdicts, and is idempotent", async () => {
  const f = await fixture(4);
  const ready = await evidence(f);
  const waiting = await evidence(f, 2);
  const stillWaiting = await evidence(f, 1);
  const approved = await evidence(f, 3);
  await db.post.update({
    where: { id: approved.proof.id },
    data: { reviewStatus: "APPROVED" },
  });
  await db.commitment.update({
    where: { id: approved.task.id },
    data: { status: "VERIFIED" },
  });
  await reconcileMissedTasks(f.circleId);
  expect(await state(ready.proof.id)).toEqual(["APPROVED", "VERIFIED", 3]);
  expect(await state(waiting.proof.id)).toEqual([
    "PENDING",
    "AWAITING_REVIEW",
    3,
  ]);
  expect(await state(approved.proof.id)).toEqual(["APPROVED", "VERIFIED", 4]);
  await reconcileMissedTasks(f.circleId);
  expect(
    await db.activityEvent.count({
      where: { entityId: ready.proof.id, kind: "PROOF_APPROVED" },
    }),
  ).toBe(1);
  // Departure keeps the earned vote; rejoining cannot restore the old target.
  await removeCircleMember(f.users[1], f.circleId, f.users[0]);
  expect(await state(waiting.proof.id)).toEqual(["APPROVED", "VERIFIED", 2]);
  expect(await state(stillWaiting.proof.id)).toEqual([
    "PENDING",
    "AWAITING_REVIEW",
    2,
  ]);
  await db.membership.create({
    data: { userId: f.users[1], circleId: f.circleId },
  });
  await reconcileProofApprovals(f.circleId);
  expect(await state(waiting.proof.id)).toEqual(["APPROVED", "VERIFIED", 2]);
  expect(await state(stillWaiting.proof.id)).toEqual([
    "PENDING",
    "AWAITING_REVIEW",
    2,
  ]);
  expect(await state(approved.proof.id)).toEqual(["APPROVED", "VERIFIED", 4]);
});

test("reconciliation never approves challenged, replaced, late, missed, cancelled, or missing-submission proof", async () => {
  const f = await fixture();
  for (const scenario of [
    "challenged",
    "challenge-review",
    "replaced",
    "late",
    "MISSED",
    "CANCELLED",
    "missing-submission",
  ]) {
    const { task, proof } = await evidence(f);
    if (scenario === "challenged")
      await db.post.update({
        where: { id: proof.id },
        data: { reviewStatus: "CHALLENGED" },
      });
    if (scenario === "challenge-review")
      await db.postApproval.create({
        data: {
          postId: proof.id,
          reviewerId: f.users[4],
          revision: 0,
          note: "",
          decision: "CHALLENGED",
          active: false,
        },
      });
    if (scenario === "replaced") {
      const replacement = await db.post.create({
        data: {
          kind: "PROOF",
          authorId: f.users[0],
          circleId: f.circleId,
          requiredApprovals: 4,
          proof: { create: { commitmentId: task.id, isLate: false } },
        },
      });
      await db.taskProof.update({
        where: { id: proof.id },
        data: { replacedById: replacement.id },
      });
    }
    if (scenario === "late")
      await db.taskProof.update({
        where: { id: proof.id },
        data: { isLate: true },
      });
    if (scenario === "MISSED" || scenario === "CANCELLED")
      await db.commitment.update({
        where: { id: task.id },
        data: { status: scenario },
      });
    if (scenario === "missing-submission")
      await db.commitment.update({
        where: { id: task.id },
        data: { proofSubmittedAt: null },
      });
    await reconcileProofApprovals(f.circleId);
    expect((await state(proof.id))[0]).toBe(
      scenario === "challenged" ? "CHALLENGED" : "PENDING",
    );
  }
});

test("leaving and deleting an approving account immediately settle remaining members' proof", async () => {
  for (const action of ["leave", "delete"] as const) {
    const f = await fixture(3);
    const { proof } = await evidence(f, 1);
    if (action === "leave")
      await changeCircleLifecycle(f.users[1], f.circleId, "leave");
    else {
      const session = await db.session.create({
        data: {
          id: randomUUID(),
          userId: f.users[1],
          token: randomUUID(),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      await deleteOwnAccount(f.users[1], session.id, "DELETE");
    }
    expect(await state(proof.id)).toEqual(["APPROVED", "VERIFIED", 1]);
    expect(
      await db.postApproval.count({
        where: { postId: proof.id, decision: "APPROVED" },
      }),
    ).toBe(1);
  }
});

test("shrinking to solo verifies pending proof without fabricating a review", async () => {
  const f = await fixture(2);
  const { proof } = await evidence(f, 0);
  await removeCircleMember(f.users[1], f.circleId, f.users[0]);
  expect(await state(proof.id)).toEqual(["APPROVED", "VERIFIED", 0]);
  expect(await db.postApproval.count({ where: { postId: proof.id } })).toBe(0);
});

test("concurrent reconciliation and a review produce one final verdict", async () => {
  const f = await fixture(4);
  const { proof } = await evidence(f, 2);
  await Promise.all([
    reconcileProofApprovals(f.circleId),
    reviewProof(proof.id, f.users[3], f.circleId, {
      decision: "APPROVED",
      note: "Complete",
    }),
  ]);
  expect(await state(proof.id)).toEqual(["APPROVED", "VERIFIED", 3]);
  expect(
    await db.activityEvent.count({
      where: { entityId: proof.id, kind: "PROOF_APPROVED" },
    }),
  ).toBe(1);
});

test("submission uses the smaller current target even before scheduled repair", async () => {
  const f = await fixture(1);
  const task = await db.commitment.create({
    data: {
      userId: f.users[0],
      circleId: f.circleId,
      title: "Submit after departure",
      day: new Date(),
      dueAt: new Date(Date.now() + 86_400_000),
      requiredApprovals: 4,
    },
  });
  const media = await db.mediaUpload.create({
    data: {
      id: `i_${randomUUID()}`,
      ownerId: f.users[0],
      circleId: f.circleId,
      mimeType: "image/png",
      sizeBytes: 100,
      objectKey: randomUUID(),
      ready: true,
    },
  });
  const proof = await submitProof(
    task.id,
    f.users[0],
    f.circleId,
    [media.id],
    null,
  );
  expect(await state(proof.id)).toEqual(["APPROVED", "VERIFIED", 0]);
});

test("pending proof settles at full-day boundaries without a new review", async () => {
  const f = await fixture(5);
  for (const votes of [2, 0]) {
    const { proof } = await evidence(f, votes);
    const threshold = proof.createdAt.getTime() + (4 - votes) * 86_400_000;
    await reconcileProofApprovals(f.circleId, new Date(threshold - 1));
    expect(await state(proof.id)).toEqual(["PENDING", "AWAITING_REVIEW", 4]);
    await reconcileProofApprovals(f.circleId, new Date(threshold));
    expect(await state(proof.id)).toEqual(["APPROVED", "VERIFIED", votes]);
  }
});

test("reviews use the aged requirement between worker runs", async () => {
  const f = await fixture(5);
  const { proof } = await evidence(f, 1);
  const now = new Date(proof.createdAt.getTime() + 2 * 86_400_000);
  await reviewProof(
    proof.id,
    f.users[2],
    f.circleId,
    {
      decision: "APPROVED",
      note: "Looks complete",
    },
    now,
  );
  expect(await state(proof.id)).toEqual(["APPROVED", "VERIFIED", 2]);

  const eligible = await evidence(f, 2);
  const eligibleAt = new Date(
    eligible.proof.createdAt.getTime() + 2 * 86_400_000,
  );
  await expect(
    reviewProof(
      eligible.proof.id,
      f.users[3],
      f.circleId,
      {
        decision: "CHALLENGED",
        note: "Late challenge",
      },
      eligibleAt,
    ),
  ).rejects.toThrow("already has a verdict");
  expect(await state(eligible.proof.id)).toEqual(["APPROVED", "VERIFIED", 2]);
});
