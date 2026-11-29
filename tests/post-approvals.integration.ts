import { afterAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use the disposable integration database.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { approvePost, reviewPost } = await import("@/lib/post-approvals");
const { getFeedPage, countProofsAwaitingVerdict } = await import(
  "@/lib/social-data"
);
const db = getPrisma();
afterAll(() => db.$disconnect());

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
  const post = await db.checkInUpdate.create({
    data: {
      checkInId: checkIn.id,
      circleId: circle.id,
      userId: users[0],
      day: new Date(),
      signal: "YAY",
      journal: "A check-in without attachments",
    },
  });
  const input = {
    kind: "check-in",
    id: post.id,
    revision: 0,
    note: "Glad you shared this.",
  };
  return { users, circleId: circle.id, post, input };
}

test("new check-ins start at zero; approvals are authorized, unique, commented, and appear in the right feeds", async () => {
  const f = await fixture();
  const state = await db.postApprovalState.findUniqueOrThrow({
    where: { checkInUpdateId: f.post.id },
  });
  // Everyone else in the four-person circle has to approve.
  expect(state).toMatchObject({ approved: false, requiredApprovals: 3 });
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
  expect(await db.postApproval.count({ where: { stateId: state.id } })).toBe(1);
  expect(
    await db.socialReply.count({ where: { checkInUpdateId: f.post.id } }),
  ).toBe(1);
  expect(
    await db.socialReply.findFirst({ where: { checkInUpdateId: f.post.id } }),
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
    expect(
      await db.postApproval.count({
        where: { state: { checkInUpdateId: f.post.id } },
      }),
    ).toBe(0);
    expect(
      (await db.mediaUpload.findUniqueOrThrow({ where: { id: mediaId } }))
        .claimed,
    ).toBe(false);

    await reviewPost(f.users[1], f.circleId, input);
    expect(
      await db.socialReply.findFirstOrThrow({
        where: { checkInUpdateId: f.post.id },
      }),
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
  const state = await db.postApprovalState.findUniqueOrThrow({
    where: { checkInUpdateId: f.post.id },
  });
  expect(state).toMatchObject({ approved: true, requiredApprovals: 2 });
  await db.user.delete({ where: { id: f.users[1] } });
  expect(
    await db.postApproval.findMany({
      where: { stateId: state.id },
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
  await db.membership.create({
    data: { circleId: g.circleId, userId: g.users[3] },
  });
  expect(
    await db.postApprovalState.findUnique({
      where: { checkInUpdateId: g.post.id },
    }),
  ).toMatchObject({ requiredApprovals: 2, approved: false });
});

test("screen-time replacement archives old votes and rejects stale evidence, including older writers", async () => {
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
  const post = await db.screenTimeSubmission.create({
    data: {
      userId: f.users[0],
      circleId: f.circleId,
      weekStart,
      readingId: a.id,
    },
  });
  const input = {
    kind: "screen-time",
    id: post.id,
    revision: 0,
    note: "The dates and average match.",
  };
  await approvePost(f.users[1], f.circleId, input);
  expect(
    await db.socialReply.findFirst({
      where: { screenTimeSubmissionId: post.id },
    }),
  ).toMatchObject({ reviewDecision: "APPROVED" });
  const b = await reading();
  await db.screenTimeSubmission.update({
    where: { id: post.id },
    data: { readingId: b.id },
  });
  await expect(approvePost(f.users[2], f.circleId, input)).rejects.toThrow(
    "changed",
  );
  const state = await db.postApprovalState.findUniqueOrThrow({
    where: { screenTimeSubmissionId: post.id },
    include: { approvals: true },
  });
  expect(state).toMatchObject({ revision: 1, approved: false });
  expect(state.approvals).toHaveLength(1);
  expect(state.approvals[0].active).toBe(false);
  expect(
    await approvePost(f.users[1], f.circleId, { ...input, revision: 1 }),
  ).toMatchObject({ approvalCount: 1 });
  await db.screenTimeSubmission.update({
    where: { id: post.id },
    data: { readingId: b.id },
  });
  expect(
    await db.postApprovalState.findUnique({ where: { id: state.id } }),
  ).toMatchObject({ revision: 1 });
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
  const event = await db.streakEvent.create({
    data: {
      userId: f.users[0],
      circleId: f.circleId,
      streakId: streak.id,
      kind: "STARTED",
      count: 0,
      dedupeKey: "start",
    },
  });
  const input = {
    kind: "streak",
    id: event.id,
    revision: 0,
    note: "Let's do it.",
  };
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
  expect(
    await db.socialReply.findFirst({
      where: { checkInUpdateId: f.post.id, authorId: f.users[2] },
    }),
  ).toMatchObject({ body: "Challenged: This needs more detail." });
  const state = await db.postApprovalState.findUniqueOrThrow({
    where: { checkInUpdateId: f.post.id },
    include: { approvals: true },
  });
  expect(state.approvals).toHaveLength(2);
  expect(
    state.approvals.find((vote) => vote.decision === "CHALLENGED"),
  ).toMatchObject({ active: false, note: challenge.note });
  // Older app writers cannot bypass the settled verdict.
  await expect(
    Promise.resolve(
      db.postApproval.create({
        data: {
          stateId: state.id,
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
  expect(
    await db.postApprovalState.findUnique({ where: { id: state.id } }),
  ).toMatchObject({ challenged: true, approved: false });
});

test("seven-day auto approval respects the boundary, challenges, votes, and repeat runs", async () => {
  const { autoApprovePendingPosts, autoApprovalDelayMs } = await import(
    "@/lib/auto-approvals"
  );
  const f = await fixture();
  const now = new Date();
  const cutoff = new Date(now.getTime() - autoApprovalDelayMs);
  await db.postApprovalState.update({
    where: { checkInUpdateId: f.post.id },
    data: { reviewStartedAt: new Date(cutoff.getTime() + 1) },
  });
  await autoApprovePendingPosts(now);
  expect(
    await db.postApprovalState.findUnique({
      where: { checkInUpdateId: f.post.id },
    }),
  ).toMatchObject({ approved: false });
  await approvePost(f.users[1], f.circleId, f.input);
  await db.postApprovalState.update({
    where: { checkInUpdateId: f.post.id },
    data: { reviewStartedAt: cutoff },
  });
  await autoApprovePendingPosts(now);
  expect(
    await db.postApprovalState.findUnique({
      where: { checkInUpdateId: f.post.id },
      include: { approvals: true },
    }),
  ).toMatchObject({
    approved: true,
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
  await db.postApprovalState.update({
    where: { checkInUpdateId: challenged.post.id },
    data: { reviewStartedAt: cutoff },
  });
  await autoApprovePendingPosts(now);
  expect(
    await db.postApprovalState.findUnique({
      where: { checkInUpdateId: challenged.post.id },
    }),
  ).toMatchObject({ approved: false, challenged: true, autoApprovedAt: null });
  expect(await autoApprovePendingPosts(now)).toEqual({ approved: 0 });
});

test("auto approval verifies only current on-time pending task proof, without invented votes", async () => {
  const { autoApprovePendingPosts, autoApprovalDelayMs } = await import(
    "@/lib/auto-approvals"
  );
  const f = await fixture();
  const now = new Date();
  const cutoff = new Date(now.getTime() - autoApprovalDelayMs);
  const make = async (
    reviewStatus: "PENDING" | "CHALLENGED",
    status: "AWAITING_REVIEW" | "CANCELLED" = "AWAITING_REVIEW",
    isLate = false,
    submittedAt = cutoff,
  ) => {
    const task = await db.commitment.create({
      data: {
        userId: f.users[0],
        circleId: f.circleId,
        day: cutoff,
        title: "Practice",
        dueAt: cutoff,
        status,
        proofSubmittedAt: cutoff,
        requiredApprovals: 2,
      },
    });
    return db.taskProof.create({
      data: {
        commitmentId: task.id,
        ownerId: f.users[0],
        circleId: f.circleId,
        isLate,
        submittedAt,
        reviewStatus,
      },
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
  const replacement = await db.taskProof.create({
    data: {
      commitmentId: replaced.commitmentId,
      ownerId: f.users[0],
      circleId: f.circleId,
      isLate: false,
      submittedAt: now,
    },
  });
  await db.taskProof.update({
    where: { id: replaced.id },
    data: { replacedById: replacement.id },
  });
  excluded.push(replaced, replacement);
  await autoApprovePendingPosts(now);
  expect(
    await db.taskProof.findUnique({
      where: { id: eligible.id },
      include: { commitment: true, reviews: true },
    }),
  ).toMatchObject({
    reviewStatus: "APPROVED",
    autoApprovedAt: now,
    commitment: { status: "VERIFIED" },
    reviews: [],
  });
  for (const proof of excluded)
    expect(
      await db.taskProof.findUnique({ where: { id: proof.id } }),
    ).toMatchObject({ reviewStatus: proof.reviewStatus, autoApprovedAt: null });
});
