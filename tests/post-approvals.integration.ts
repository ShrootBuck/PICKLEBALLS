import { afterAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use the disposable integration database.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { approvePost } = await import("@/lib/post-approvals");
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
  expect(state).toMatchObject({ approved: false, requiredApprovals: 2 });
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
  const results = await Promise.allSettled([
    approvePost(f.users[1], f.circleId, f.input),
    approvePost(f.users[1], f.circleId, f.input),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await db.postApproval.count({ where: { stateId: state.id } })).toBe(1);
  expect(
    await db.socialReply.count({ where: { checkInUpdateId: f.post.id } }),
  ).toBe(1);
  expect((await feed(f.users[1], { pendingOnly: true })).items).toHaveLength(0);
  expect(
    (await feed(f.users[1], { timelineOnly: true })).items[0],
  ).toMatchObject({ approvalCount: 1, reviewStatus: "PENDING" });
  expect(await approvePost(f.users[2], f.circleId, f.input)).toMatchObject({
    approvalCount: 2,
    reviewStatus: "APPROVED",
  });
  expect(await countProofsAwaitingVerdict(f.circleId, f.users[3])).toBe(0);
  await expect(approvePost(f.users[3], f.circleId, f.input)).rejects.toThrow(
    "already verified",
  );
});

test("departures lower targets and preserve earned approvals; growth never raises a pending target", async () => {
  const f = await fixture(6);
  await approvePost(f.users[1], f.circleId, f.input);
  await db.membership.deleteMany({
    where: { circleId: f.circleId, userId: { in: f.users.slice(3) } },
  });
  const state = await db.postApprovalState.findUniqueOrThrow({
    where: { checkInUpdateId: f.post.id },
  });
  expect(state).toMatchObject({ approved: true, requiredApprovals: 1 });
  await db.user.delete({ where: { id: f.users[1] } });
  expect(
    await db.postApproval.findFirst({ where: { stateId: state.id } }),
  ).toMatchObject({ reviewerId: null, active: true });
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
  ).toMatchObject({ requiredApprovals: 1, approved: false });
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
