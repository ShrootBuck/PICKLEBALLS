import { afterAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { createCheckInPost } from "../scripts/post-fixtures";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use the disposable integration database.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { approvalTarget, reviewPost, settlePostApprovals } = await import(
  "@/lib/post-approvals"
);
const { publishScreenTime } = await import("@/lib/screen-time-server");
const { serializable } = await import("@/lib/transaction");
const publishScreenTimeForTest = (
  userId: string,
  circleId: string,
  readingId: string,
  caption?: string,
) =>
  serializable(async (tx) =>
    publishScreenTime(
      tx,
      userId,
      circleId,
      await tx.screenTimeReading.findUniqueOrThrow({
        where: { id: readingId },
      }),
      caption,
    ),
  );
const { getFeedPage, countProofsAwaitingVerdict } = await import(
  "@/lib/social-data"
);
const db = getPrisma();
afterAll(() => db.$disconnect());

type Review = { id: string; revision: number; note?: string };
const approvePost = (reviewerId: string, circleId: string, input: Review) =>
  reviewPost(reviewerId, circleId, { ...input, decision: "APPROVED" });

async function fixture(size = 4) {
  const users = Array.from({ length: size }, () => randomUUID());
  await db.user.createMany({
    data: users.map((id) => ({ id, name: id, email: `${id}@example.invalid` })),
  });
  const circle = await db.circle.create({
    data: { name: "Post approvals", slug: randomUUID() },
  });
  await db.membership.createMany({
    data: users.map((userId) => ({ userId, circleId: circle.id })),
  });
  const checkIn = await db.checkIn.create({
    data: {
      circleId: circle.id,
      userId: users[0],
      day: new Date(),
      signal: "YAY",
    },
  });
  const post = await createCheckInPost(db, {
    checkInId: checkIn.id,
    circleId: circle.id,
    userId: users[0],
    day: new Date(),
    signal: "YAY",
    journal: "A check-in without attachments",
    requiredApprovals: size - 1,
  });
  const input = { id: post.id, revision: 0, note: "Glad you shared this." };
  return { users, circleId: circle.id, post, input };
}

const status = (id: string) =>
  db.post.findUniqueOrThrow({ where: { id }, include: { approvals: true } });

test("check-ins need everyone else; approvals are authorized, unique, commented, and appear in the right feeds", async () => {
  const f = await fixture();
  // Everyone else in the four-person circle has to approve.
  expect(await status(f.post.id)).toMatchObject({
    reviewStatus: "PENDING",
    requiredApprovals: 3,
  });
  const feed = (viewerId: string, options = {}) =>
    getFeedPage({ viewerId, circleId: f.circleId, ...options });
  expect(
    (await feed(f.users[1], { pendingOnly: true })).items[0],
  ).toMatchObject({ id: f.post.id, approvalCount: 0, canReview: true });
  expect((await feed(f.users[1], { timelineOnly: true })).items).toHaveLength(
    0,
  );
  expect((await feed(f.users[0], { pendingOnly: true })).items).toHaveLength(0);
  expect(await countProofsAwaitingVerdict(f.circleId, f.users[1])).toBe(1);
  await expect(approvePost(f.users[0], f.circleId, f.input)).rejects.toThrow(
    "own post",
  );
  await expect(approvePost("outsider", f.circleId, f.input)).rejects.toThrow(
    "no longer",
  );
  await expect(
    approvePost(f.users[1], "wrong-circle", f.input),
  ).rejects.toThrow("not found");
  await expect(
    approvePost(f.users[1], f.circleId, { ...f.input, note: "  " }),
  ).rejects.toThrow("comment");
  const note = 'The villain says "I’ll kill you" in the last scene.';
  const approval = { ...f.input, note };
  const results = await Promise.allSettled([
    approvePost(f.users[1], f.circleId, approval),
    approvePost(f.users[1], f.circleId, approval),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await db.postApproval.count({ where: { postId: f.post.id } })).toBe(1);
  expect(await db.socialReply.count({ where: { postId: f.post.id } })).toBe(1);
  expect(
    await db.socialReply.findFirst({ where: { postId: f.post.id } }),
  ).toMatchObject({ reviewDecision: "APPROVED", body: note });
  expect((await feed(f.users[1], { pendingOnly: true })).items).toHaveLength(0);
  expect(
    (await feed(f.users[1], { timelineOnly: true })).items[0],
  ).toMatchObject({ approvalCount: 1, reviewStatus: "PENDING" });
  expect(await approvePost(f.users[2], f.circleId, f.input)).toMatchObject({
    approvalCount: 2,
    reviewStatus: "PENDING",
  });
  // The last member still sees it waiting on them, like any pending post.
  expect(await countProofsAwaitingVerdict(f.circleId, f.users[3])).toBe(1);
  expect(await approvePost(f.users[3], f.circleId, f.input)).toMatchObject({
    approvalCount: 3,
    reviewStatus: "APPROVED",
  });
  expect(await countProofsAwaitingVerdict(f.circleId, f.users[3])).toBe(0);
  await expect(approvePost(f.users[1], f.circleId, f.input)).rejects.toThrow(
    "already verified",
  );
});

test("post review attachments are claimed with the verdict and roll back on invalid ownership", async () => {
  for (const decision of ["APPROVED", "CHALLENGED"] as const) {
    const f = await fixture();
    const mediaId = `i_${randomUUID()}`;
    await db.mediaUpload.create({
      data: {
        id: mediaId,
        ownerId: f.users[1],
        circleId: f.circleId,
        objectKey: randomUUID(),
        mimeType: "image/png",
        sizeBytes: 10,
        ready: true,
      },
    });
    const input = { ...f.input, decision, mediaIds: [mediaId] };
    await expect(reviewPost(f.users[2], f.circleId, input)).rejects.toThrow(
      "Attachments are unavailable",
    );
    expect(await db.postApproval.count({ where: { postId: f.post.id } })).toBe(
      0,
    );
    expect(
      (await db.mediaUpload.findUniqueOrThrow({ where: { id: mediaId } }))
        .claimed,
    ).toBe(false);

    await reviewPost(f.users[1], f.circleId, input);
    expect(
      await db.socialReply.findFirstOrThrow({ where: { postId: f.post.id } }),
    ).toMatchObject({ reviewDecision: decision, mediaIds: [mediaId] });
    expect(
      (await db.mediaUpload.findUniqueOrThrow({ where: { id: mediaId } }))
        .claimed,
    ).toBe(true);
  }
});

test("departures lower targets and preserve earned approvals; growth never raises a pending target", async () => {
  const f = await fixture(6);
  await approvePost(f.users[1], f.circleId, f.input);
  await approvePost(f.users[2], f.circleId, f.input);
  await db.membership.deleteMany({
    where: { circleId: f.circleId, userId: { in: f.users.slice(3) } },
  });
  await settlePostApprovals(f.circleId);
  expect(await status(f.post.id)).toMatchObject({
    reviewStatus: "APPROVED",
    requiredApprovals: 2,
  });
  await db.user.delete({ where: { id: f.users[1] } });
  expect(
    await db.postApproval.findMany({
      where: { postId: f.post.id },
      orderBy: { createdAt: "asc" },
      select: { reviewerId: true, active: true },
    }),
  ).toEqual([
    { reviewerId: null, active: true },
    { reviewerId: f.users[2], active: true },
  ]);
  const g = await fixture(4);
  await db.membership.deleteMany({
    where: { circleId: g.circleId, userId: g.users[3] },
  });
  await settlePostApprovals(g.circleId);
  await db.membership.create({
    data: { circleId: g.circleId, userId: g.users[3] },
  });
  await settlePostApprovals(g.circleId);
  expect(await status(g.post.id)).toMatchObject({
    requiredApprovals: 2,
    reviewStatus: "PENDING",
  });
});

test("screen-time replacement archives old votes and rejects stale evidence", async () => {
  const f = await fixture();
  const weekStart = new Date("2026-10-19");
  const reading = async () => {
    const media = await db.mediaUpload.create({
      data: {
        id: randomUUID(),
        ownerId: f.users[0],
        circleId: f.circleId,
        objectKey: randomUUID(),
        mimeType: "image/png",
        sizeBytes: 10,
        ready: true,
        claimed: true,
      },
    });
    return db.screenTimeReading.create({
      data: {
        userId: f.users[0],
        circleId: f.circleId,
        mediaId: media.id,
        weekStart,
        dailyAverageMinutes: 60,
        totalMinutes: 420,
      },
    });
  };
  const a = await reading();
  const submission = await publishScreenTimeForTest(
    f.users[0],
    f.circleId,
    a.id,
    "Down an hour",
  );
  const post = await status(submission.id);
  expect(post).toMatchObject({
    kind: "SCREEN_TIME",
    body: "Down an hour",
    mediaIds: [a.mediaId],
    requiredApprovals: 3,
  });
  const input = {
    id: submission.id,
    revision: 0,
    note: "The dates and average match.",
  };
  await approvePost(f.users[1], f.circleId, input);
  expect(
    await db.socialReply.findFirst({ where: { postId: submission.id } }),
  ).toMatchObject({ reviewDecision: "APPROVED" });
  await db.post.update({
    where: { id: submission.id },
    data: { reviewStartedAt: new Date(Date.now() - 86_400_000) },
  });
  expect(approvalTarget(await status(submission.id), 4).target).toBe(2);
  const b = await reading();
  await publishScreenTimeForTest(f.users[0], f.circleId, b.id);
  await expect(approvePost(f.users[2], f.circleId, input)).rejects.toThrow(
    "changed",
  );
  const replaced = await status(submission.id);
  expect(replaced).toMatchObject({
    body: "Down an hour",
    revision: 1,
    reviewStatus: "PENDING",
    mediaIds: [b.mediaId],
  });
  expect(approvalTarget(replaced, 4, replaced.reviewStartedAt).target).toBe(3);
  expect(replaced.approvals).toHaveLength(1);
  expect(replaced.approvals[0].active).toBe(false);
  expect(
    await approvePost(f.users[1], f.circleId, { ...input, revision: 1 }),
  ).toMatchObject({ approvalCount: 1 });
  // Republishing the same read is not a new revision.
  await publishScreenTimeForTest(f.users[0], f.circleId, b.id);
  expect(await status(submission.id)).toMatchObject({ revision: 1 });
});

test("circle streak posts require approval while private streak events stay inaccessible", async () => {
  const f = await fixture();
  const streak = await db.streak.create({
    data: {
      userId: f.users[0],
      circleId: f.circleId,
      title: "Read daily",
      kind: "BUILD",
      visibility: "CIRCLE",
    },
  });
  const event = await db.post.create({
    data: {
      kind: "STREAK",
      authorId: f.users[0],
      circleId: f.circleId,
      requiredApprovals: 3,
      streakEvent: {
        create: {
          streakId: streak.id,
          kind: "STARTED",
          count: 0,
          dedupeKey: "start",
        },
      },
    },
  });
  const input = { id: event.id, revision: 0, note: "Let's do it." };
  expect(
    (
      await getFeedPage({
        viewerId: f.users[1],
        circleId: f.circleId,
        pendingOnly: true,
      })
    ).items.map((p) => p.kind),
  ).toContain("streak");
  await approvePost(f.users[1], f.circleId, input);
  await settlePostApprovals(
    f.circleId,
    new Date(event.reviewStartedAt.getTime() + 2 * 86_400_000),
  );
  expect((await status(event.id)).reviewStatus).toBe("APPROVED");
  await db.streak.update({
    where: { id: streak.id },
    data: { visibility: "PRIVATE" },
  });
  await expect(approvePost(f.users[2], f.circleId, input)).rejects.toThrow(
    "not found",
  );
  expect(
    (
      await getFeedPage({
        viewerId: f.users[2],
        circleId: f.circleId,
        pendingOnly: true,
      })
    ).items.map((p) => p.kind),
  ).not.toContain("streak");
  expect(await countProofsAwaitingVerdict(f.circleId, f.users[2])).toBe(1);
});

test("challenges preserve votes and discussion, leave Review, and block verification", async () => {
  const f = await fixture(6);
  await approvePost(f.users[1], f.circleId, f.input);
  const challenge = {
    ...f.input,
    decision: "CHALLENGED",
    note: "This needs more detail.",
  };
  await expect(reviewPost(f.users[0], f.circleId, challenge)).rejects.toThrow(
    "own post",
  );
  await expect(reviewPost("outsider", f.circleId, challenge)).rejects.toThrow(
    "no longer",
  );
  await expect(
    reviewPost(f.users[2], f.circleId, { ...challenge, note: " " }),
  ).rejects.toThrow("comment");
  await expect(
    reviewPost(f.users[2], f.circleId, { ...challenge, revision: 1 }),
  ).rejects.toThrow("changed");
  expect(await reviewPost(f.users[2], f.circleId, challenge)).toMatchObject({
    reviewStatus: "CHALLENGED",
    approvalCount: 1,
    canReview: false,
  });
  await expect(approvePost(f.users[3], f.circleId, f.input)).rejects.toThrow(
    "challenged",
  );
  expect(await countProofsAwaitingVerdict(f.circleId, f.users[3])).toBe(0);
  expect(
    (
      await getFeedPage({
        viewerId: f.users[3],
        circleId: f.circleId,
        timelineOnly: true,
      })
    ).items[0],
  ).toMatchObject({ reviewStatus: "CHALLENGED", canReview: false });
  // The decision shows as a badge, so the comment keeps the reviewer's words.
  expect(
    await db.socialReply.findFirst({
      where: { postId: f.post.id, authorId: f.users[2] },
    }),
  ).toMatchObject({ body: challenge.note, reviewDecision: "CHALLENGED" });
  const post = await status(f.post.id);
  expect(post.approvals).toHaveLength(2);
  expect(
    post.approvals.find((vote) => vote.decision === "CHALLENGED"),
  ).toMatchObject({ active: false, note: challenge.note });
  // Direct writers cannot bypass the settled verdict.
  await expect(
    Promise.resolve(
      db.postApproval.create({
        data: {
          postId: f.post.id,
          reviewerId: f.users[3],
          revision: 0,
          note: "Old client",
        },
      }),
    ),
  ).rejects.toThrow();
  await db.membership.deleteMany({
    where: { circleId: f.circleId, userId: { in: f.users.slice(3) } },
  });
  await settlePostApprovals(f.circleId);
  expect(await status(f.post.id)).toMatchObject({ reviewStatus: "CHALLENGED" });
});

test("daily approval reduction respects the boundary, challenges, votes, and repeat runs", async () => {
  const f = await fixture();
  const now = new Date();
  const cutoff = new Date(now.getTime() - 2 * 86_400_000);
  await db.post.update({
    where: { id: f.post.id },
    data: { reviewStartedAt: new Date(cutoff.getTime() + 1) },
  });
  expect(
    await reviewPost(
      f.users[1],
      f.circleId,
      {
        ...f.input,
        decision: "APPROVED",
      },
      undefined,
      now,
    ),
  ).toMatchObject({
    requiredApprovals: 2,
  });
  await settlePostApprovals(f.circleId, now);
  expect(await status(f.post.id)).toMatchObject({ reviewStatus: "PENDING" });
  await db.post.update({
    where: { id: f.post.id },
    data: { reviewStartedAt: cutoff },
  });
  await settlePostApprovals(f.circleId, now);
  expect(await status(f.post.id)).toMatchObject({
    reviewStatus: "APPROVED",
    autoApprovedAt: now,
    approvals: [{ reviewerId: f.users[1] }],
  });
  expect(await countProofsAwaitingVerdict(f.circleId, f.users[2])).toBe(0);
  expect(
    (
      await getFeedPage({
        viewerId: f.users[2],
        circleId: f.circleId,
        timelineOnly: true,
      })
    ).items[0],
  ).toMatchObject({
    reviewStatus: "APPROVED",
    autoApprovedAt: now.toISOString(),
  });
  const challenged = await fixture();
  await reviewPost(challenged.users[1], challenged.circleId, {
    ...challenged.input,
    decision: "CHALLENGED",
  });
  await db.post.update({
    where: { id: challenged.post.id },
    data: { reviewStartedAt: cutoff },
  });
  await settlePostApprovals(challenged.circleId, now);
  expect(await status(challenged.post.id)).toMatchObject({
    reviewStatus: "CHALLENGED",
    autoApprovedAt: null,
  });
  expect(await settlePostApprovals(f.circleId, now)).toEqual({ verified: 0 });
});

test("aged proof targets verify only current on-time pending task proof, without invented votes", async () => {
  const f = await fixture();
  const now = new Date();
  const cutoff = new Date(now.getTime() - 2 * 86_400_000);
  const make = async (
    reviewStatus: "PENDING" | "CHALLENGED",
    taskStatus: "AWAITING_REVIEW" | "CANCELLED" = "AWAITING_REVIEW",
    isLate = false,
    createdAt = cutoff,
  ) => {
    const task = await db.commitment.create({
      data: {
        userId: f.users[0],
        circleId: f.circleId,
        day: cutoff,
        title: "Practice",
        dueAt: cutoff,
        status: taskStatus,
        proofSubmittedAt: cutoff,
        requiredApprovals: 2,
      },
    });
    return db.post.create({
      data: {
        kind: "PROOF",
        authorId: f.users[0],
        circleId: f.circleId,
        createdAt,
        reviewStatus,
        requiredApprovals: 2,
        proof: { create: { commitmentId: task.id, isLate } },
      },
      include: { proof: true },
    });
  };
  const eligible = await make("PENDING");
  const excluded = [
    await make("CHALLENGED"),
    await make("PENDING", "CANCELLED"),
    await make("PENDING", "AWAITING_REVIEW", true),
    await make(
      "PENDING",
      "AWAITING_REVIEW",
      false,
      new Date(cutoff.getTime() + 1),
    ),
  ];
  const replaced = await make("PENDING");
  const replacement = await db.post.create({
    data: {
      kind: "PROOF",
      authorId: f.users[0],
      circleId: f.circleId,
      createdAt: now,
      requiredApprovals: 2,
      proof: {
        create: {
          commitmentId: replaced.proof?.commitmentId ?? "",
          isLate: false,
        },
      },
    },
  });
  await db.taskProof.update({
    where: { id: replaced.id },
    data: { replacedById: replacement.id },
  });
  excluded.push(replaced, { ...replacement, proof: null });
  await settlePostApprovals(f.circleId, now);
  expect(
    await db.post.findUnique({
      where: { id: eligible.id },
      include: { proof: { include: { commitment: true } }, approvals: true },
    }),
  ).toMatchObject({
    reviewStatus: "APPROVED",
    autoApprovedAt: now,
    proof: { commitment: { status: "VERIFIED" } },
    approvals: [],
  });
  for (const post of excluded)
    expect(await db.post.findUnique({ where: { id: post.id } })).toMatchObject({
      reviewStatus: post.reviewStatus,
      autoApprovedAt: null,
    });
});
