import {
  afterAll,
  beforeAll,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error(
    "Run this suite with bun run test:integration. It requires disposable Postgres.",
  );
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { getFeedPage } = await import("@/lib/social-data");
const { getPostLikes, setPostLike } = await import("@/lib/post-likes");
const { createSocialReply } = await import("@/lib/social-replies");
const {
  completeSoloTask,
  createCommitment,
  submitProof,
  reviewProof,
  updateCommitment,
  setCheckIn,
  reconcileMissedTasks,
} = await import("@/lib/tasks");
const { resolveLegacyFocus } = await import("@/lib/social-routing");
const { notifyReplyReceived } = await import("@/lib/notifications");
const { confirmScreenTime } = await import("@/lib/screen-time-server");
const { latestScreenTimeWeek } = await import("@/lib/screen-time");
const { requireDateKey } = await import("@/lib/time");
const prisma = getPrisma();
const now = new Date("2026-09-08T20:00:00Z");
setSystemTime(now);
const ids = {
  circle: "test-circle",
  other: "other-circle",
  solo: "solo-circle",
  owner: "test-owner",
  peer: "test-peer",
  outsider: "test-outsider",
};
async function task(ownerId = ids.owner, circleId = ids.circle, date = now) {
  return createCommitment(
    ownerId,
    circleId,
    {
      title: "Finish physics problems",
    },
    date,
  );
}
async function media(ownerId = ids.owner, circleId = ids.circle, ready = true) {
  const id = `i_${randomUUID()}`;
  await prisma.mediaUpload.create({
    data: {
      id,
      ownerId,
      circleId,
      mimeType: "image/png",
      sizeBytes: 100,
      objectKey: id,
      ready,
    },
  });
  return id;
}
async function proof() {
  const commitment = await task();
  return submitProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [await media()],
    null,
    now,
  );
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: [
      { id: ids.owner, email: "owner@example.invalid", name: "Owner" },
      { id: ids.peer, email: "peer@example.invalid", name: "Peer" },
      { id: ids.outsider, email: "outsider@example.invalid", name: "Outsider" },
    ],
  });
  await prisma.circle.createMany({
    data: [ids.circle, ids.other, ids.solo].map((id) => ({
      id,
      slug: id,
      name: id,
    })),
  });
  await prisma.membership.createMany({
    data: [
      { userId: ids.owner, circleId: ids.circle, role: "OWNER" },
      { userId: ids.peer, circleId: ids.circle },
      { userId: ids.outsider, circleId: ids.other },
      { userId: ids.owner, circleId: ids.solo, role: "OWNER" },
    ],
  });
});
afterAll(async () => {
  setSystemTime();
  await prisma.$disconnect();
});

test("migration backfills only missing updates, preserves timestamps and day discussions", async () => {
  const updates = await prisma.checkInUpdate.findMany({
    where: { circleId: "legacy-circle" },
    orderBy: { createdAt: "asc" },
  });
  expect(updates.map((u) => u.id)).toEqual([
    "legacy_old-day",
    "existing-update",
  ]);
  expect(updates[0].createdAt.toISOString()).toBe("2026-08-01T18:12:34.123Z");
  const reply = await prisma.socialReply.findUniqueOrThrow({
    where: { id: "old-reply" },
  });
  expect(reply.checkInId).toBe("old-day");
  expect(reply.checkInUpdateId).toBeNull();
  expect(await resolveLegacyFocus("legacy-circle", "old-day")).toContain(
    "discussion=legacy",
  );
});

test("pagination visits every record exactly once across equal timestamps and kinds", async () => {
  const circle = await prisma.circle.create({
    data: { slug: "pagination", name: "Pagination" },
  });
  await prisma.membership.create({
    data: { userId: ids.owner, circleId: circle.id },
  });
  for (let i = 0; i < 27; i++) {
    const commitment = await task(ids.owner, circle.id);
    await prisma.taskProof.create({
      data: {
        id: `equal-proof-${String(i).padStart(2, "0")}`,
        ownerId: ids.owner,
        circleId: circle.id,
        commitmentId: commitment.id,
        submittedAt: now,
        isLate: false,
      },
    });
  }
  const { checkIn } = await setCheckIn(
    ids.owner,
    circle.id,
    "YAY",
    "First",
    now,
  );
  await prisma.checkInUpdate.deleteMany({ where: { circleId: circle.id } });
  await prisma.checkInUpdate.createMany({
    data: Array.from({ length: 24 }, (_, i) => ({
      id: `equal-check-${String(i).padStart(2, "0")}`,
      checkInId: checkIn.id,
      userId: ids.owner,
      circleId: circle.id,
      day: requireDateKey("2026-09-08"),
      signal: "YAY" as const,
      createdAt: now,
    })),
  });
  await prisma.screenTimeReading.createMany({
    data: Array.from({ length: 23 }, (_, i) => ({
      id: `equal-screen-reading-${i}`,
      userId: ids.owner,
      circleId: circle.id,
      mediaId: `equal-screen-media-${i}`,
      dailyAverageMinutes: 120,
      weekStart: new Date(now.getTime() - i * 7 * 86400_000),
    })),
  });
  await prisma.screenTimeSubmission.createMany({
    data: Array.from({ length: 23 }, (_, i) => ({
      id: `equal-screen-${String(i).padStart(2, "0")}`,
      userId: ids.owner,
      circleId: circle.id,
      readingId: `equal-screen-reading-${i}`,
      weekStart: new Date(now.getTime() - i * 7 * 86400_000),
      submittedAt: now,
    })),
  });
  let cursor: string | undefined;
  const all: string[] = [];
  do {
    const page = await getFeedPage({
      viewerId: ids.owner,
      circleId: circle.id,
      cursor,
    });
    expect(page.items.length).toBeLessThanOrEqual(20);
    all.push(...page.items.map((p) => p.id));
    cursor = page.nextCursor || undefined;
  } while (cursor);
  expect(all).toHaveLength(74);
  expect(new Set(all).size).toBe(74);
  expect(all[49]).toBe("equal-proof-00");
  expect(all[50]).toBe("equal-check-23");
  await expect(
    getFeedPage({
      viewerId: ids.owner,
      circleId: circle.id,
      memberId: ids.outsider,
    }),
  ).rejects.toThrow("Member not found");
});

test("pending proof is immediate; verdict updates its status without reordering", async () => {
  const posted = await proof();
  let page = await getFeedPage({ viewerId: ids.peer, circleId: ids.circle });
  const before = page.items.find((p) => p.id === posted.id);
  expect(before?.kind === "proof" && before.canReview).toBe(true);
  await reviewProof(
    posted.id,
    ids.peer,
    ids.circle,
    { decision: "APPROVED", note: "Every answer and working is visible." },
    now,
  );
  page = await getFeedPage({ viewerId: ids.peer, circleId: ids.circle });
  const after = page.items.find((p) => p.id === posted.id);
  expect(after?.createdAt).toBe(before?.createdAt);
  expect(after?.kind === "proof" && after.reviewStatus).toBe("APPROVED");
  expect(
    (
      await prisma.commitment.findUniqueOrThrow({
        where: { id: posted.commitmentId },
      })
    ).status,
  ).toBe("VERIFIED");
});

test("likes are idempotent, unique per target, isolated, and do not notify", async () => {
  const posted = await proof();
  const input = {
    targetType: "PROOF" as const,
    targetId: posted.id,
    liked: true,
  };
  const notifications = await prisma.notification.count();
  const results = await Promise.all([
    setPostLike(ids.peer, ids.circle, input),
    setPostLike(ids.peer, ids.circle, input),
  ]);
  expect(results).toEqual([
    { likeCount: 1, likedByMe: true },
    { likeCount: 1, likedByMe: true },
  ]);
  expect(await setPostLike(ids.owner, ids.circle, input)).toEqual({
    likeCount: 2,
    likedByMe: true,
  });
  await setPostLike(ids.peer, ids.circle, { ...input, liked: false });
  expect(
    await setPostLike(ids.peer, ids.circle, { ...input, liked: false }),
  ).toEqual({ likeCount: 1, likedByMe: false });
  await expect(setPostLike(ids.outsider, ids.circle, input)).rejects.toThrow(
    "Member not found",
  );
  await expect(setPostLike(ids.outsider, ids.other, input)).rejects.toThrow(
    "Post not found",
  );
  expect(await prisma.notification.count()).toBe(notifications);
  await expect(
    Promise.resolve(
      prisma.postLike.create({
        data: { userId: ids.peer, circleId: ids.circle },
      }),
    ),
  ).rejects.toThrow();
});

test("liked-by lists are private, paginated, and survive a removed cursor like", async () => {
  const posted = await proof();
  const input = { targetType: "PROOF" as const, targetId: posted.id };
  expect(await getPostLikes(ids.owner, ids.circle, input)).toEqual({
    people: [],
    nextCursor: null,
  });
  const people = Array.from({ length: 52 }, (_, i) => ({
    id: `like-person-${i.toString().padStart(2, "0")}`,
    email: `like-person-${i}@example.invalid`,
    name: `Person ${i}`,
    initials: "P",
  }));
  await prisma.user.createMany({ data: people });
  await prisma.membership.createMany({
    data: people.map(({ id }) => ({ userId: id, circleId: ids.circle })),
  });
  await prisma.postLike.createMany({
    data: people.map(({ id }) => ({
      id: `like-${id}`,
      userId: id,
      circleId: ids.circle,
      proofId: posted.id,
    })),
  });
  const first = await getPostLikes(ids.owner, ids.circle, input);
  expect(first.people).toHaveLength(50);
  expect(first.people[0]).toEqual({
    id: people[0].id,
    name: "Person 0",
    initials: "P",
    image: null,
  });
  expect(first.nextCursor).not.toBeNull();
  if (!first.nextCursor) throw new Error("Expected another page");
  await prisma.postLike.delete({ where: { id: first.nextCursor } });
  const second = await getPostLikes(ids.owner, ids.circle, {
    ...input,
    after: first.nextCursor,
  });
  expect(second.people.map((person) => person.id)).toEqual(
    people.slice(50).map((person) => person.id),
  );
  expect(second.nextCursor).toBeNull();
  await expect(getPostLikes(ids.outsider, ids.circle, input)).rejects.toThrow(
    "Member not found",
  );
  await expect(getPostLikes(ids.outsider, ids.other, input)).rejects.toThrow(
    "Post not found",
  );
  await expect(
    getPostLikes(ids.owner, ids.circle, { ...input, targetId: "missing" }),
  ).rejects.toThrow("Post not found");
  await prisma.user.deleteMany({
    where: { id: { in: people.map((person) => person.id) } },
  });
});

test("comment and verdict likes persist, isolate circles, and cascade on deletion", async () => {
  const { getProofDiscussion } = await import("@/lib/proof-discussion");
  const posted = await proof();
  const reply = await createSocialReply(ids.owner, ids.circle, {
    targetType: "PROOF",
    targetId: posted.id,
    body: "A comment worth liking",
  });
  const review = await reviewProof(
    posted.id,
    ids.peer,
    ids.circle,
    { decision: "APPROVED", note: "Looks good" },
    now,
  );
  for (const [targetType, targetId] of [
    ["REPLY", reply.id],
    ["REVIEW", review.id],
  ] as const) {
    const input = { targetType, targetId, liked: true };
    expect(
      await Promise.all([
        setPostLike(ids.peer, ids.circle, input),
        setPostLike(ids.peer, ids.circle, input),
      ]),
    ).toEqual([
      { likeCount: 1, likedByMe: true },
      { likeCount: 1, likedByMe: true },
    ]);
    expect(await setPostLike(ids.owner, ids.circle, input)).toEqual({
      likeCount: 2,
      likedByMe: true,
    });
    await expect(setPostLike(ids.outsider, ids.circle, input)).rejects.toThrow(
      "Member not found",
    );
    await expect(setPostLike(ids.outsider, ids.other, input)).rejects.toThrow(
      "Post not found",
    );
    expect(
      (await getPostLikes(ids.owner, ids.circle, input)).people
        .map((person) => person.id)
        .sort(),
    ).toEqual([ids.owner, ids.peer].sort());
    await expect(getPostLikes(ids.outsider, ids.circle, input)).rejects.toThrow(
      "Member not found",
    );
    await expect(getPostLikes(ids.outsider, ids.other, input)).rejects.toThrow(
      "Post not found",
    );
    await setPostLike(ids.owner, ids.circle, { ...input, liked: false });
    expect(
      await setPostLike(ids.owner, ids.circle, { ...input, liked: false }),
    ).toEqual({ likeCount: 1, likedByMe: false });
  }
  const peer = await getProofDiscussion(
    ids.circle,
    posted.id,
    undefined,
    ids.peer,
  );
  const owner = await getProofDiscussion(
    ids.circle,
    posted.id,
    undefined,
    ids.owner,
  );
  for (const rows of [peer.replies, peer.verdicts])
    expect(rows[0]).toMatchObject({ likeCount: 1, likedByMe: true });
  for (const rows of [owner.replies, owner.verdicts])
    expect(rows[0]).toMatchObject({ likeCount: 1, likedByMe: false });
  await expect(
    Promise.resolve(
      prisma.postLike.create({
        data: {
          userId: ids.owner,
          circleId: ids.circle,
          proofId: posted.id,
          replyId: reply.id,
        },
      }),
    ),
  ).rejects.toThrow();
  await prisma.socialReply.delete({ where: { id: reply.id } });
  await prisma.taskProofReview.delete({ where: { id: review.id } });
  expect(
    await prisma.postLike.count({
      where: { OR: [{ replyId: reply.id }, { reviewId: review.id }] },
    }),
  ).toBe(0);
  await expect(
    setPostLike(ids.peer, ids.circle, {
      targetType: "REPLY",
      targetId: reply.id,
      liked: true,
    }),
  ).rejects.toThrow("Post not found");
});

test("each check-in has independent comments and likes, while day comments stay intact", async () => {
  const first = await setCheckIn(
    ids.owner,
    ids.circle,
    "YAY",
    "Morning plan",
    now,
  );
  const second = await setCheckIn(
    ids.owner,
    ids.circle,
    "NAY",
    "Stuck on the last question",
    now,
  );
  const a = await createSocialReply(ids.peer, ids.circle, {
    targetType: "CHECK_IN_UPDATE",
    targetId: first.update.id,
    body: "Good start",
    mediaIds: [],
  });
  await createSocialReply(ids.peer, ids.circle, {
    targetType: "CHECK_IN_UPDATE",
    targetId: second.update.id,
    body: "I can explain that one",
    mediaIds: [],
  });
  await createSocialReply(ids.peer, ids.circle, {
    targetType: "CHECK_IN",
    targetId: first.checkIn.id,
    body: "Day discussion",
    mediaIds: [],
  });
  await setPostLike(ids.peer, ids.circle, {
    targetType: "CHECK_IN_UPDATE",
    targetId: first.update.id,
    liked: true,
  });
  const posts = (
    await getFeedPage({ viewerId: ids.peer, circleId: ids.circle })
  ).items.filter((p) => p.kind === "check-in");
  expect(posts.find((p) => p.id === first.update.id)?.commentCount).toBe(1);
  expect(posts.find((p) => p.id === second.update.id)?.likeCount).toBe(0);
  expect(posts.find((p) => p.id === first.update.id)?.legacyCommentCount).toBe(
    1,
  );
  await expect(
    createSocialReply(ids.outsider, ids.other, {
      targetType: "CHECK_IN_UPDATE",
      targetId: first.update.id,
      body: "No access",
      mediaIds: [],
    }),
  ).rejects.toThrow("Check-in not found");
  await expect(
    Promise.resolve(
      prisma.socialReply.create({
        data: {
          authorId: ids.peer,
          circleId: ids.circle,
          checkInId: first.checkIn.id,
          checkInUpdateId: first.update.id,
          body: "Invalid",
        },
      }),
    ),
  ).rejects.toThrow();
  await notifyReplyReceived({
    replyId: a.id,
    authorId: ids.peer,
    circleId: ids.circle,
  });
  const notice = await prisma.notification.findFirstOrThrow({
    where: { recipientId: ids.owner, entityId: first.update.id },
  });
  expect(notice.data).toMatchObject({
    url: `/posts/check-in/${first.update.id}?circle=${ids.circle}#comments`,
    replyId: a.id,
  });
});

test("challenge, deliberate replacement restrictions, and old URLs preserve proof history", async () => {
  const posted = await proof();
  await expect(
    reviewProof(
      posted.id,
      ids.peer,
      ids.circle,
      { decision: "CHALLENGED", note: "" },
      now,
    ),
  ).rejects.toThrow("Add a comment");
  await expect(
    reviewProof(
      posted.id,
      ids.peer,
      ids.circle,
      { decision: "APPROVED", note: "   " },
      now,
    ),
  ).rejects.toThrow("Add a comment");
  await expect(
    reviewProof(posted.id, ids.peer, ids.circle, { decision: "APPROVED" }, now),
  ).rejects.toThrow("Add a comment");
  await expect(
    reviewProof(
      posted.id,
      ids.owner,
      ids.circle,
      { decision: "APPROVED", note: "Mine" },
      now,
    ),
  ).rejects.toThrow("own homework");
  await expect(
    submitProof(
      posted.commitmentId,
      ids.owner,
      ids.circle,
      [await media()],
      "",
      now,
    ),
  ).rejects.toThrow("already has proof");
  await reviewProof(
    posted.id,
    ids.peer,
    ids.circle,
    { decision: "CHALLENGED", note: "The last page is missing." },
    now,
  );
  const replacement = await submitProof(
    posted.commitmentId,
    ids.owner,
    ids.circle,
    [await media()],
    "Added the missing page",
    new Date(now.getTime() + 1),
  );
  const page = await getFeedPage({ viewerId: ids.peer, circleId: ids.circle });
  expect(page.items.some((p) => p.id === posted.id)).toBe(false);
  expect(page.items.some((p) => p.id === replacement.id)).toBe(true);
  expect(
    (await prisma.taskProof.findUniqueOrThrow({ where: { id: posted.id } }))
      .replacedById,
  ).toBe(replacement.id);
  expect(await resolveLegacyFocus(ids.circle, posted.id)).toContain(
    `/posts/proof/${posted.id}`,
  );
  expect(await resolveLegacyFocus(ids.other, posted.id)).toBeNull();
  await expect(
    updateCommitment(
      posted.commitmentId,
      ids.owner,
      ids.circle,
      { title: "Easier task" },
      now,
    ),
  ).rejects.toThrow("promise stays fixed");
});

test("solo members can mark tasks done without proof, but only while solo and before the deadline", async () => {
  const solo = await task(ids.owner, ids.solo);
  const done = await completeSoloTask(solo.id, ids.owner, ids.solo, now);
  expect(done.status).toBe("VERIFIED");
  expect(
    await prisma.taskProof.count({ where: { commitmentId: solo.id } }),
  ).toBe(0);
  expect(
    await prisma.commitment.findUniqueOrThrow({ where: { id: solo.id } }),
  ).toMatchObject({ status: "VERIFIED", proofSubmittedAt: null });
  // Repeating the request is harmless.
  await expect(
    completeSoloTask(solo.id, ids.owner, ids.solo, now),
  ).resolves.toMatchObject({ status: "VERIFIED" });
  const late = await task(ids.owner, ids.solo, now);
  await expect(
    completeSoloTask(
      late.id,
      ids.owner,
      ids.solo,
      new Date(late.dueAt.getTime() + 1),
    ),
  ).rejects.toThrow("deadline passed");
  const shared = await task(ids.owner, ids.circle, now);
  await expect(
    completeSoloTask(shared.id, ids.owner, ids.circle, now),
  ).rejects.toThrow("other members");
  expect(
    await prisma.commitment.findUniqueOrThrow({ where: { id: shared.id } }),
  ).toMatchObject({ status: "OPEN" });
});

test("solo circles verify immediately; deadlines close first submissions but allow challenged replacements", async () => {
  const solo = await task(ids.owner, ids.solo);
  expect(solo.requiredApprovals).toBe(0);
  const posted = await submitProof(
    solo.id,
    ids.owner,
    ids.solo,
    [await media(ids.owner, ids.solo)],
    "",
    now,
  );
  expect(posted.reviewStatus).toBe("APPROVED");
  expect(
    await prisma.commitment.findUniqueOrThrow({ where: { id: solo.id } }),
  ).toMatchObject({ status: "VERIFIED", proofSubmittedAt: now });
  const feed = await getFeedPage({ circleId: ids.solo, viewerId: ids.owner });
  expect(feed.items.find((item) => item.id === posted.id)).toMatchObject({
    reviewStatus: "APPROVED",
    requiredApprovals: 0,
    canReview: false,
  });
  expect(
    await prisma.taskProofReview.count({ where: { proofId: posted.id } }),
  ).toBe(0);
  expect(
    await prisma.notification.count({ where: { circleId: ids.solo } }),
  ).toBe(0);
  const previous = await task(
    ids.owner,
    ids.circle,
    new Date("2026-09-07T20:00:00Z"),
  );
  await expect(
    submitProof(previous.id, ids.owner, ids.circle, [await media()], "", now),
  ).rejects.toThrow("window is closed");
  const challenged = await proof();
  await reviewProof(
    challenged.id,
    ids.peer,
    ids.circle,
    { decision: "CHALLENGED", note: "Missing page" },
    now,
  );
  await expect(
    submitProof(
      challenged.commitmentId,
      ids.owner,
      ids.circle,
      [await media()],
      "",
      new Date("2026-09-09T20:00:00Z"),
    ),
  ).resolves.toMatchObject({ isLate: false, reviewStatus: "PENDING" });
});

test("solo queued proof verifies after processing past the deadline and retries only once", async () => {
  const { queueProof } = await import("@/lib/pending-proof");
  const commitment = await task(ids.owner, ids.solo);
  const attachment = await media(ids.owner, ids.solo, false);
  await prisma.mediaUpload.update({
    where: { id: attachment },
    data: { uploadedAt: now },
  });
  const queued = await queueProof(
    commitment.id,
    ids.owner,
    ids.solo,
    [attachment],
    "Solo proof",
    now,
  );
  const later = new Date(now.getTime() + 2 * 86_400_000);
  await reconcileMissedTasks(ids.solo, later);
  await prisma.mediaUpload.update({
    where: { id: attachment },
    data: { ready: true },
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const published = await submitProof(
      commitment.id,
      ids.owner,
      ids.solo,
      [attachment],
      queued.note,
      later,
      queued.id,
    );
    expect(published).toMatchObject({
      reviewStatus: "APPROVED",
      isLate: false,
    });
  }
  expect(
    await prisma.commitment.findUniqueOrThrow({ where: { id: commitment.id } }),
  ).toMatchObject({ status: "VERIFIED", proofSubmittedAt: now });
  expect(
    await prisma.taskProof.count({ where: { commitmentId: commitment.id } }),
  ).toBe(1);
  const savedProof = await prisma.taskProof.findFirstOrThrow({
    where: { commitmentId: commitment.id },
  });
  expect(
    await prisma.activityEvent.count({
      where: {
        circleId: ids.solo,
        kind: "PROOF_APPROVED",
        entityId: savedProof.id,
      },
    }),
  ).toBe(1);
});

test("solo tasks retain zero approvals after a peer joins; new tasks need review", async () => {
  const { createCircle } = await import("@/lib/circles");
  const { circle } = await createCircle(ids.owner, "Solo becoming a group");
  const original = await task(ids.owner, circle.id);
  await prisma.membership.create({
    data: { userId: ids.peer, circleId: circle.id },
  });
  const joined = await task(ids.owner, circle.id);
  expect(original.requiredApprovals).toBe(0);
  expect(joined.requiredApprovals).toBe(1);
  for (const [commitment, status] of [
    [original, "APPROVED"],
    [joined, "PENDING"],
  ] as const) {
    const posted = await submitProof(
      commitment.id,
      ids.owner,
      circle.id,
      [await media(ids.owner, circle.id)],
      null,
      now,
    );
    expect(posted.reviewStatus).toBe(status);
  }
});

test("one-person plans can RSVP and complete without waiting for another member", async () => {
  const { createCircle } = await import("@/lib/circles");
  const {
    proposeBucketItem,
    planBucketItem,
    voteOnBucketItem,
    requestBucketItemCompletion,
  } = await import("@/lib/bucket-list");
  const { getBucketItem, countBucketVotesAwaiting } = await import(
    "@/lib/bucket-list-data"
  );
  const { circle } = await createCircle(ids.owner, "Solo plans");
  const scheduledFor = new Date(now.getTime() + 86_400_000);
  for (const everyoneRequired of [false, true]) {
    const idea = await proposeBucketItem(
      ids.owner,
      circle.id,
      { circleId: circle.id, title: "Watch a film" },
      now,
    );
    const plan = await planBucketItem(
      idea.id,
      ids.owner,
      circle.id,
      {
        scheduledFor: scheduledFor.toISOString(),
        minimumParticipants: 1,
        everyoneRequired,
        planVersion: 0,
      },
      now,
    );
    expect(
      await voteOnBucketItem(
        idea.id,
        ids.owner,
        circle.id,
        {
          stage: "RSVP",
          inFavor: true,
          planVersion: plan.planVersion,
        },
        now,
      ),
    ).toEqual({ status: "ACTIVE" });
    expect(
      await requestBucketItemCompletion(
        idea.id,
        ids.owner,
        circle.id,
        {
          participantIds: [ids.owner],
          planVersion: plan.planVersion,
        },
        scheduledFor,
      ),
    ).toEqual({ status: "COMPLETED" });
    expect(
      (await getBucketItem(circle.id, idea.id, ids.owner))?.item,
    ).toMatchObject({
      status: "COMPLETED",
      stage: null,
      needsMyVote: false,
      completionParticipantIds: [ids.owner],
    });
    expect(await countBucketVotesAwaiting(circle.id, ids.owner)).toBe(0);
  }
});

test("unready or wrong-circle media rolls back proof creation and preserves retry", async () => {
  const commitment = await task();
  const attachment = await media(ids.owner, ids.circle, false);
  await expect(
    submitProof(
      commitment.id,
      ids.owner,
      ids.circle,
      [attachment],
      "Keep this caption",
      now,
    ),
  ).rejects.toThrow("Attachments are unavailable");
  expect(
    await prisma.taskProof.count({ where: { commitmentId: commitment.id } }),
  ).toBe(0);
  await prisma.mediaUpload.update({
    where: { id: attachment },
    data: { ready: true },
  });
  const posted = await submitProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [attachment],
    "Keep this caption",
    now,
  );
  expect(posted.ownerNote).toBe("Keep this caption");
  await reviewProof(
    posted.id,
    ids.peer,
    ids.circle,
    { decision: "APPROVED", note: "The evidence is clear without AI." },
    now,
  );
  expect(
    (await prisma.taskProof.findUniqueOrThrow({ where: { id: posted.id } }))
      .reviewStatus,
  ).toBe("APPROVED");
});

test("feed access rejects nonmembers and foreign profile filters", async () => {
  await expect(
    getFeedPage({ viewerId: ids.outsider, circleId: ids.circle }),
  ).rejects.toThrow("Member not found");
  await expect(
    getFeedPage({
      viewerId: ids.owner,
      circleId: ids.circle,
      memberId: ids.outsider,
    }),
  ).rejects.toThrow("Member not found");
  const privatePage = await getFeedPage({
    viewerId: ids.outsider,
    circleId: ids.other,
  });
  expect(privatePage.items).toEqual([]);
});

test("screen-time readings stay private until confirmation and confirmation is idempotent", async () => {
  const reading = await prisma.screenTimeReading.create({
    data: {
      userId: ids.owner,
      circleId: ids.circle,
      mediaId: await media(),
      weekStart: requireDateKey(latestScreenTimeWeek("America/Phoenix")),
      dailyAverageMinutes: 123,
    },
  });
  expect(
    await prisma.screenTimeSubmission.count({
      where: { readingId: reading.id },
    }),
  ).toBe(0);
  await expect(
    confirmScreenTime(ids.peer, ids.circle, reading.id),
  ).rejects.toThrow();
  const before = await getFeedPage({
    viewerId: ids.peer,
    circleId: ids.circle,
  });
  expect(
    before.items.some(
      (post) => post.kind === "screen-time" && post.mediaId === reading.mediaId,
    ),
  ).toBe(false);
  const first = await confirmScreenTime(ids.owner, ids.circle, reading.id);
  const second = await confirmScreenTime(ids.owner, ids.circle, reading.id);
  expect(first.id).toBe(second.id);
  const after = await getFeedPage({ viewerId: ids.peer, circleId: ids.circle });
  expect(
    after.items.some(
      (post) => post.kind === "screen-time" && post.id === first.id,
    ),
  ).toBe(true);
  expect(
    await prisma.screenTimeSubmission.count({
      where: { readingId: reading.id },
    }),
  ).toBe(1);

  expect(
    await setPostLike(ids.peer, ids.circle, {
      targetType: "SCREEN_TIME",
      targetId: first.id,
      liked: true,
    }),
  ).toEqual({ likeCount: 1, likedByMe: true });
  await createSocialReply(ids.peer, ids.circle, {
    targetType: "SCREEN_TIME",
    targetId: first.id,
    body: "Nice drop this week",
  });
  const notification = await prisma.notification.findFirstOrThrow({
    where: {
      recipientId: ids.owner,
      kind: "REPLY_POSTED",
      entityId: first.id,
    },
  });
  expect((notification.data as { url: string }).url).toContain(
    `/posts/screen-time/${first.id}`,
  );
  const detail = await getFeedPage({
    viewerId: ids.peer,
    circleId: ids.circle,
    proofIds: [],
    checkInIds: [],
    screenTimeIds: [first.id],
  });
  expect(detail.items).toHaveLength(1);
  expect(detail.items[0]).toMatchObject({
    kind: "screen-time",
    id: first.id,
    likeCount: 1,
    likedByMe: true,
    commentCount: 1,
  });
});

test("pending video proof stays private, reserves attachments, and publishes exactly once after encoding", async () => {
  const { queueProof } = await import("@/lib/pending-proof");
  const commitment = await task();
  const video = `v_${randomUUID()}`;
  await prisma.mediaUpload.create({
    data: {
      id: video,
      ownerId: ids.owner,
      circleId: ids.circle,
      mimeType: "video/mp4",
      sizeBytes: BigInt(5 * 1024 ** 3),
      objectKey: `staging/${video}`,
      uploadedAt: now,
    },
  });
  const queued = await queueProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [video],
    "Big video",
    now,
  );
  expect(
    (
      await queueProof(
        commitment.id,
        ids.owner,
        ids.circle,
        [video],
        "Big video",
        now,
      )
    ).id,
  ).toBe(queued.id);
  expect(
    await prisma.taskProof.count({ where: { commitmentId: commitment.id } }),
  ).toBe(0);
  await expect(
    submitProof(commitment.id, ids.owner, ids.circle, [video], null, now),
  ).rejects.toThrow("processing");
  await expect(
    submitProof(
      commitment.id,
      ids.owner,
      ids.circle,
      [video],
      null,
      now,
      queued.id,
    ),
  ).rejects.toThrow("Attachments");
  await prisma.mediaUpload.update({
    where: { id: video },
    data: { ready: true, progress: 100 },
  });
  const published = await submitProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [video],
    queued.note,
    queued.createdAt,
    queued.id,
  );
  const retried = await submitProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [video],
    queued.note,
    queued.createdAt,
    queued.id,
  );
  expect(retried.id).toBe(published.id);
  expect(
    await prisma.taskProof.count({ where: { commitmentId: commitment.id } }),
  ).toBe(1);
  expect(
    (await prisma.pendingProof.findUniqueOrThrow({ where: { id: queued.id } }))
      .proofId,
  ).toBe(published.id);
  expect(
    (await prisma.mediaUpload.findUniqueOrThrow({ where: { id: video } }))
      .claimed,
  ).toBe(true);
  expect(published.isLate).toBe(false);
});

test("pending proof rejects foreign media and late submissions atomically", async () => {
  const { queueProof } = await import("@/lib/pending-proof");
  const commitment = await task();
  const foreign = await media(ids.outsider, ids.other);
  await expect(
    queueProof(commitment.id, ids.owner, ids.circle, [foreign], null, now),
  ).rejects.toThrow("Attachments");
  expect(
    await prisma.pendingProof.count({ where: { commitmentId: commitment.id } }),
  ).toBe(0);
  const own = await media();
  await expect(
    queueProof(
      commitment.id,
      ids.owner,
      ids.circle,
      [own],
      null,
      new Date("2026-09-09T20:00:00Z"),
    ),
  ).rejects.toThrow("closed");
  expect(
    (await prisma.mediaUpload.findUniqueOrThrow({ where: { id: own } }))
      .pendingProofId,
  ).toBeNull();
});

test("a queued submission cannot publish after its owner leaves the circle", async () => {
  const { queueProof } = await import("@/lib/pending-proof");
  const userId = `departed-${randomUUID()}`;
  await prisma.user.create({
    data: {
      id: userId,
      email: `${userId}@example.invalid`,
      name: "Departed member",
    },
  });
  await prisma.membership.create({ data: { userId, circleId: ids.circle } });
  const commitment = await task(userId);
  const attachment = await media(userId);
  const pending = await queueProof(
    commitment.id,
    userId,
    ids.circle,
    [attachment],
    null,
    now,
  );
  await prisma.membership.delete({
    where: { userId_circleId: { userId, circleId: ids.circle } },
  });
  await expect(
    submitProof(
      commitment.id,
      userId,
      ids.circle,
      [attachment],
      null,
      now,
      pending.id,
    ),
  ).rejects.toThrow("no longer a member");
  expect(
    await prisma.taskProof.count({ where: { commitmentId: commitment.id } }),
  ).toBe(0);
});

test("mood posts preserve full journals and feelings in circle timelines without expiry", async () => {
  const journal = "A longer reflection.\n".repeat(100);
  const { update } = await setCheckIn(
    ids.owner,
    ids.circle,
    "NAY",
    undefined,
    now,
    {
      valence: -57,
      feelings: ["Worried", "Tired"],
      impacts: ["school", "sleep"],
      prompt: "What about school is making you feel worried?",
      journal,
    },
  );
  const later = await setCheckIn(ids.owner, ids.circle, "YAY", undefined, now, {
    valence: 86,
    feelings: ["Excited", "Joyful"],
    impacts: [],
    prompt: "What made you feel excited?",
    journal: "",
  });
  expect(update.journal).toBe(journal.trim());
  expect(update.feelings).toEqual(["Worried", "Tired"]);
  expect(update.valence).toBe(-57);
  expect(later.update.valence).toBe(86);
  expect(later.update.prompt).toBeNull();
  const feed = await getFeedPage({
    viewerId: ids.peer,
    circleId: ids.circle,
    proofIds: [],
    checkInIds: [update.id, later.update.id],
  });
  expect(feed.items).toHaveLength(2);
  const saved = feed.items.find((post) => post.id === update.id);
  expect(saved?.body).toBe(journal.trim());
  expect(saved?.kind === "check-in" && saved.valence).toBe(-57);
  expect(saved?.kind === "check-in" && saved.feelings).toEqual([
    "Worried",
    "Tired",
  ]);
  expect(saved?.kind === "check-in" && saved.impacts).toEqual([
    "school",
    "sleep",
  ]);
  expect(saved?.kind === "check-in" && saved.prompt).toBe(
    "What about school is making you feel worried?",
  );
  const first = await getFeedPage({
    viewerId: ids.peer,
    circleId: ids.circle,
    proofIds: [],
    checkInIds: [update.id, later.update.id],
    limit: 1,
  });
  const second = await getFeedPage({
    viewerId: ids.peer,
    circleId: ids.circle,
    proofIds: [],
    checkInIds: [update.id, later.update.id],
    limit: 1,
    cursor: first.nextCursor ?? undefined,
  });
  expect([...first.items, ...second.items].map((post) => post.id)).toEqual(
    feed.items.map((post) => post.id),
  );
  await expect(
    getFeedPage({ viewerId: ids.outsider, circleId: ids.circle }),
  ).rejects.toThrow("Member not found");
});

test("everyone else must approve; partial approvals stay queued and concurrent final votes verify once", async () => {
  const circleId = `half-circle-${randomUUID()}`;
  const fourth = `fourth-${randomUUID()}`;
  await prisma.user.create({
    data: { id: fourth, email: `${fourth}@example.invalid`, name: "Fourth" },
  });
  await prisma.circle.create({
    data: { id: circleId, slug: circleId, name: "Everyone signs off" },
  });
  await prisma.membership.createMany({
    data: [ids.owner, ids.peer, ids.outsider, fourth].map((userId) => ({
      userId,
      circleId,
    })),
  });
  const commitment = await task(ids.owner, circleId);
  const posted = await submitProof(
    commitment.id,
    ids.owner,
    circleId,
    [await media(ids.owner, circleId)],
    null,
    now,
  );
  const verdict = {
    decision: "APPROVED",
    note: "All the required work is visible.",
  };
  await expect(
    reviewProof(posted.id, ids.owner, circleId, verdict, now),
  ).rejects.toThrow("own homework");
  const first = await reviewProof(posted.id, ids.peer, circleId, verdict, now);
  expect(first).toMatchObject({
    proofStatus: "PENDING",
    approvalCount: 1,
    requiredApprovals: 3,
  });
  expect(
    (
      await prisma.commitment.findUniqueOrThrow({
        where: { id: commitment.id },
      })
    ).status,
  ).toBe("AWAITING_REVIEW");
  for (const viewerId of [ids.owner, ids.peer, ids.outsider]) {
    const pending = await getFeedPage({
      viewerId,
      circleId,
    });
    expect(pending.items).toHaveLength(1);
    expect(pending.items[0]).toMatchObject({
      id: posted.id,
      reviewStatus: "PENDING",
      approvalCount: 1,
      requiredApprovals: 3,
      canReview: viewerId === ids.outsider,
    });
  }
  expect(
    (await getFeedPage({ viewerId: ids.peer, circleId, pendingOnly: true }))
      .items,
  ).toHaveLength(0);
  await expect(
    reviewProof(posted.id, ids.peer, circleId, verdict, now),
  ).rejects.toThrow("already reviewed");
  const results = await Promise.allSettled([
    reviewProof(posted.id, ids.outsider, circleId, verdict, now),
    reviewProof(posted.id, fourth, circleId, verdict, now),
  ]);
  // Both last votes count. Serializable retries make exactly one of them final.
  expect(
    results
      .map((result) =>
        result.status === "fulfilled" ? result.value.proofStatus : "rejected",
      )
      .sort(),
  ).toEqual(["APPROVED", "PENDING"]);
  expect(
    await prisma.activityEvent.count({
      where: {
        entityId: posted.id,
        kind: "PROOF_APPROVED",
        summary: { contains: "(3/3)" },
      },
    }),
  ).toBe(1);
  expect(
    (
      await prisma.commitment.findUniqueOrThrow({
        where: { id: commitment.id },
      })
    ).status,
  ).toBe("VERIFIED");
  expect(
    (await getFeedPage({ viewerId: ids.owner, circleId, pendingOnly: true }))
      .items,
  ).toHaveLength(0);
  expect(
    (await getFeedPage({ viewerId: ids.owner, circleId })).items[0],
  ).toMatchObject({
    id: posted.id,
    reviewStatus: "APPROVED",
    createdAt: posted.submittedAt.toISOString(),
  });
  // New members never reopen an already verified proof.
  const extra = `extra-${randomUUID()}`;
  await prisma.user.create({
    data: { id: extra, email: `${extra}@example.invalid`, name: "New member" },
  });
  await prisma.membership.create({ data: { userId: extra, circleId } });
  expect(
    (await getFeedPage({ viewerId: extra, circleId, pendingOnly: true })).items,
  ).toHaveLength(0);
});

test("removing a member lowers the threshold and verifies qualifying pending proof", async () => {
  const { removeCircleMember } = await import("@/lib/circles");
  const circleId = `departing-${randomUUID()}`;
  await prisma.circle.create({
    data: { id: circleId, slug: circleId, name: "Departure" },
  });
  const fourth = `departing-fourth-${randomUUID()}`;
  await prisma.user.create({
    data: { id: fourth, email: `${fourth}@example.invalid`, name: "Fourth" },
  });
  await prisma.membership.createMany({
    data: [ids.owner, ids.peer, ids.outsider, fourth].map((userId) => ({
      userId,
      circleId,
      role: userId === ids.owner ? ("OWNER" as const) : ("MEMBER" as const),
    })),
  });
  const commitment = await task(ids.owner, circleId);
  const posted = await submitProof(
    commitment.id,
    ids.owner,
    circleId,
    [await media(ids.owner, circleId)],
    null,
    now,
  );
  for (const reviewer of [ids.peer, fourth])
    await reviewProof(
      posted.id,
      reviewer,
      circleId,
      { decision: "APPROVED", note: "Complete." },
      now,
    );
  expect(
    (await prisma.taskProof.findUniqueOrThrow({ where: { id: posted.id } }))
      .reviewStatus,
  ).toBe("PENDING");
  await removeCircleMember(ids.outsider, circleId, ids.owner);
  expect(
    (await prisma.taskProof.findUniqueOrThrow({ where: { id: posted.id } }))
      .reviewStatus,
  ).toBe("APPROVED");
  expect(
    (
      await prisma.commitment.findUniqueOrThrow({
        where: { id: commitment.id },
      })
    ).status,
  ).toBe("VERIFIED");
});

test("pending queue pagination is newest first and cannot reuse timeline cursors", async () => {
  const circleId = `queue-${randomUUID()}`;
  await prisma.circle.create({
    data: { id: circleId, slug: circleId, name: "Queue" },
  });
  await prisma.membership.createMany({
    data: [ids.owner, ids.peer].map((userId) => ({ userId, circleId })),
  });
  const commitment = await task(ids.owner, circleId);
  await prisma.taskProof.createMany({
    data: Array.from({ length: 25 }, (_, i) => ({
      id: `${circleId}-${String(i).padStart(2, "0")}`,
      circleId,
      ownerId: ids.owner,
      commitmentId: commitment.id,
      isLate: false,
      submittedAt: new Date(now.getTime() + i * 1000),
    })),
  });
  expect(
    (await getFeedPage({ viewerId: ids.owner, circleId, pendingOnly: true }))
      .items,
  ).toHaveLength(0);
  const first = await getFeedPage({
    viewerId: ids.peer,
    circleId,
    pendingOnly: true,
  });
  const next = await getFeedPage({
    viewerId: ids.peer,
    circleId,
    pendingOnly: true,
    cursor: first.nextCursor ?? undefined,
  });
  expect([...first.items, ...next.items].map((p) => p.id)).toEqual(
    Array.from(
      { length: 25 },
      (_, i) => `${circleId}-${String(24 - i).padStart(2, "0")}`,
    ),
  );
  expect(next.nextCursor).toBeNull();
  await expect(
    getFeedPage({
      viewerId: ids.peer,
      circleId,
      cursor: first.nextCursor ?? undefined,
    }),
  ).rejects.toThrow("Invalid feed cursor");
});

test("proof discussion includes verdict conversations, paginates replies, and isolates circles", async () => {
  const { getProofDiscussion } = await import("@/lib/proof-discussion");
  const posted = await proof();
  const review = await reviewProof(
    posted.id,
    ids.peer,
    ids.circle,
    { decision: "APPROVED", note: "Looks good." },
    now,
  );
  expect(review.note).toBe("Looks good.");
  const later = new Date(now.getTime() + 1000);
  await prisma.socialReply.createMany({
    data: Array.from({ length: 55 }, (_, index) => ({
      id: `discussion-${posted.id}-${String(index).padStart(2, "0")}`,
      circleId: ids.circle,
      authorId: ids.owner,
      body: `Comment ${index}`,
      ...(index % 2 ? { reviewId: review.id } : { proofId: posted.id }),
      createdAt: later,
    })),
  });
  const first = await getProofDiscussion(ids.circle, posted.id);
  expect(first.replies).toHaveLength(50);
  expect(first.hasMore).toBe(true);
  expect(first.verdicts).toHaveLength(1);
  expect(first.verdicts[0]).toMatchObject({
    body: "Looks good.",
    verdict: "APPROVED",
  });
  expect(first.replies.some((reply) => reply.replyContext)).toBe(true);
  const second = await getProofDiscussion(
    ids.circle,
    posted.id,
    first.replies.at(-1)?.id,
  );
  expect(second.replies).toHaveLength(5);
  expect(second.hasMore).toBe(false);
  expect(
    new Set([...first.replies, ...second.replies].map((reply) => reply.id))
      .size,
  ).toBe(55);
  const other = await getProofDiscussion(ids.other, posted.id);
  expect(other.replies).toEqual([]);
  expect(other.verdicts).toEqual([]);
  await expect(
    getProofDiscussion(ids.other, posted.id, first.replies[0].id),
  ).rejects.toThrow("Reply not found");
  const feed = await getFeedPage({
    viewerId: ids.owner,
    circleId: ids.circle,
    proofIds: [posted.id],
    checkInIds: [],
  });
  // The approval's comment counts alongside the 55 replies.
  expect(feed.items[0].commentCount).toBe(56);
  expect(await resolveLegacyFocus(ids.circle, review.id)).toContain(
    "#comments",
  );
});

test("check-in media is claimed atomically and included in the feed", async () => {
  const photo = await media();
  const video = `v_${randomUUID()}`;
  await prisma.mediaUpload.create({
    data: {
      id: video,
      ownerId: ids.owner,
      circleId: ids.circle,
      mimeType: "video/mp4",
      sizeBytes: 100,
      objectKey: video,
      ready: true,
    },
  });
  const { update } = await setCheckIn(
    ids.owner,
    ids.circle,
    "YAY",
    undefined,
    now,
    {
      valence: 57,
      feelings: [],
      impacts: [],
      journal: "Today",
      mediaIds: [photo, video],
    },
  );
  const feed = await getFeedPage({
    viewerId: ids.peer,
    circleId: ids.circle,
    proofIds: [],
    checkInIds: [update.id],
  });
  expect(feed.items[0].kind === "check-in" && feed.items[0].mediaIds).toEqual([
    photo,
    video,
  ]);
  expect(
    await prisma.mediaUpload.count({
      where: { id: { in: [photo, video] }, claimed: true },
    }),
  ).toBe(2);
  for (const invalid of [
    photo,
    await media(ids.peer),
    await media(ids.owner, ids.other),
    await media(ids.owner, ids.circle, false),
  ]) {
    const fresh = await media();
    const before = await prisma.checkInUpdate.count();
    await expect(
      setCheckIn(ids.owner, ids.circle, "YAY", undefined, now, {
        valence: 57,
        feelings: [],
        impacts: [],
        journal: "",
        mediaIds: [fresh, invalid],
      }),
    ).rejects.toThrow("Attachments are unavailable");
    expect(await prisma.checkInUpdate.count()).toBe(before);
    expect(
      (await prisma.mediaUpload.findUniqueOrThrow({ where: { id: fresh } }))
        .claimed,
    ).toBe(false);
  }
});

test("inactive challenges leave current tasks after seven days, retaining history and recovery", async () => {
  const { currentTaskFilter, canSubmitProof } = await import(
    "@/lib/task-policy"
  );
  const { getSocialMembers } = await import("@/lib/social-data");
  const created = new Date(now.getTime() - 7 * 86400000 - 60_000);
  const challenged = new Date(now.getTime() - 7 * 86400000);
  const commitment = await task(ids.owner, ids.circle, created);
  const posted = await submitProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [await media()],
    null,
    created,
  );
  const visible = async (at = now) =>
    !!(await prisma.commitment.findFirst({
      where: { id: commitment.id, ...currentTaskFilter(at) },
    }));
  // The proof is visible while a reviewer can still challenge it.
  expect(await visible(challenged)).toBe(true);
  const review = await reviewProof(
    posted.id,
    ids.peer,
    ids.circle,
    {
      decision: "CHALLENGED",
      note: "The final answer is missing.",
    },
    challenged,
  );
  expect(await visible(new Date(now.getTime() - 1))).toBe(true);
  expect(await visible()).toBe(false);
  expect(
    (await getSocialMembers(ids.circle))
      .find((m) => m.id === ids.owner)
      ?.tasks.some((t) => t.id === commitment.id),
  ).toBe(false);
  const historical = (
    await getSocialMembers(
      ids.circle,
      commitment.day.toISOString().slice(0, 10),
    )
  )
    .find((m) => m.id === ids.owner)
    ?.tasks.find((t) => t.id === commitment.id);
  expect(historical?.proof?.reviewStatus).toBe("CHALLENGED");
  const stored = await prisma.commitment.findUniqueOrThrow({
    where: { id: commitment.id },
  });
  expect(stored.status).toBe("OPEN");
  expect(canSubmitProof(stored, now)).toBe(true);

  // All three discussion entry points bring a challenge back to Unresolved.
  for (const [targetType, targetId] of [
    ["COMMITMENT", commitment.id],
    ["PROOF", posted.id],
    ["REVIEW", review.id],
  ] as const) {
    const reply = await createSocialReply(ids.owner, ids.circle, {
      targetType,
      targetId,
      body: "Here is some follow-up context.",
      mediaIds: [],
    });
    // Prisma's database default uses the real clock, not Bun's mocked clock.
    await prisma.socialReply.update({
      where: { id: reply.id },
      data: { createdAt: now },
    });
    expect(await visible()).toBe(true);
    expect(await visible(new Date(now.getTime() + 7 * 86400000))).toBe(false);
    await prisma.socialReply.delete({ where: { id: reply.id } });
    expect(await visible()).toBe(false);
  }
  const replacement = await submitProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [await media()],
    null,
    now,
  );
  expect(replacement.reviewStatus).toBe("PENDING");
  expect(await visible()).toBe(true);
  expect(await visible(new Date(now.getTime() + 30 * 86400000))).toBe(true);
  expect(
    (await prisma.taskProof.findUniqueOrThrow({ where: { id: posted.id } }))
      .reviewStatus,
  ).toBe("CHALLENGED");
  expect(
    await prisma.taskProofReview.count({ where: { proofId: posted.id } }),
  ).toBe(1);
  await reviewProof(
    replacement.id,
    ids.peer,
    ids.circle,
    {
      decision: "APPROVED",
      note: "The final answer is now included.",
    },
    now,
  );
  expect(await visible()).toBe(false);
});

test("overnight tasks remain visible and accept queued proof after midnight", async () => {
  const { getSocialMembers } = await import("@/lib/social-data");
  const { queueProof } = await import("@/lib/pending-proof");
  const { dateKey } = await import("@/lib/time");
  const morning = new Date();
  const yesterday = new Date(morning.getTime() - 23 * 60 * 60 * 1000);
  const commitment = await task(ids.owner, ids.circle, yesterday);
  expect(commitment.dueAt.getTime() - commitment.createdAt.getTime()).toBe(
    86400000,
  );
  const members = await getSocialMembers(
    ids.circle,
    dateKey("America/Phoenix", morning),
  );
  expect(
    members
      .find((m) => m.id === ids.owner)
      ?.tasks.some((t) => t.id === commitment.id),
  ).toBe(true);
  const queued = await queueProof(
    commitment.id,
    ids.owner,
    ids.circle,
    [await media()],
    null,
    morning,
  );
  const posted = await submitProof(
    commitment.id,
    ids.owner,
    ids.circle,
    queued.mediaIds,
    null,
    queued.createdAt,
    queued.id,
  );
  expect(posted.isLate).toBe(false);
});

test("hourly reconciliation misses only tasks without an accepted submission", async () => {
  const { queueProof } = await import("@/lib/pending-proof");
  const circle = await prisma.circle.create({
    data: { slug: `expiration-${randomUUID()}`, name: "Expiration" },
  });
  await prisma.membership.createMany({
    data: [ids.owner, ids.peer].map((userId) => ({
      userId,
      circleId: circle.id,
    })),
  });
  const createdAt = new Date(now.getTime() - 86_400_000);
  const postedAt = new Date(now.getTime() - 60_000);
  const open = await task(ids.owner, circle.id, createdAt);
  const renegotiated = await task(ids.owner, circle.id, createdAt);
  await updateCommitment(
    renegotiated.id,
    ids.owner,
    circle.id,
    {
      title: "Changed promise",
    },
    postedAt,
  );
  const awaiting = await task(ids.owner, circle.id, createdAt);
  const pending = await submitProof(
    awaiting.id,
    ids.owner,
    circle.id,
    [await media(ids.owner, circle.id)],
    null,
    postedAt,
  );
  const verified = await task(ids.owner, circle.id, createdAt);
  const approved = await submitProof(
    verified.id,
    ids.owner,
    circle.id,
    [await media(ids.owner, circle.id)],
    null,
    postedAt,
  );
  await reviewProof(
    approved.id,
    ids.peer,
    circle.id,
    { decision: "APPROVED", note: "Looks good." },
    postedAt,
  );
  const encoding = await task(ids.owner, circle.id, createdAt);
  const attachment = await media(ids.owner, circle.id);
  const queued = await queueProof(
    encoding.id,
    ids.owner,
    circle.id,
    [attachment],
    null,
    postedAt,
  );
  const fresh = await task(
    ids.owner,
    circle.id,
    new Date(createdAt.getTime() + 1),
  );

  const reviewQueue = await getFeedPage({
    viewerId: ids.peer,
    circleId: circle.id,
    pendingOnly: true,
  });
  expect(
    reviewQueue.items.find((post) => post.id === pending.id),
  ).toMatchObject({ expired: false, canReview: true });
  expect((await reconcileMissedTasks(circle.id, now)).count).toBe(2);
  expect((await reconcileMissedTasks(circle.id, now)).count).toBe(0);
  expect(
    await prisma.commitment.count({
      where: { id: { in: [open.id, renegotiated.id] }, status: "MISSED" },
    }),
  ).toBe(2);
  expect(
    (await prisma.commitment.findUniqueOrThrow({ where: { id: awaiting.id } }))
      .status,
  ).toBe("AWAITING_REVIEW");
  expect(
    (await prisma.commitment.findUniqueOrThrow({ where: { id: verified.id } }))
      .status,
  ).toBe("VERIFIED");
  expect(
    (await prisma.commitment.findUniqueOrThrow({ where: { id: fresh.id } }))
      .status,
  ).toBe("OPEN");
  const reviewTime = new Date(now.getTime() + 60_000);
  expect(
    (
      await reviewProof(
        pending.id,
        ids.peer,
        circle.id,
        { decision: "APPROVED", note: "Looks good." },
        reviewTime,
      )
    ).proofStatus,
  ).toBe("APPROVED");
  const published = await submitProof(
    encoding.id,
    ids.owner,
    circle.id,
    queued.mediaIds,
    null,
    queued.createdAt,
    queued.id,
  );
  expect(
    (await prisma.commitment.findUniqueOrThrow({ where: { id: encoding.id } }))
      .status,
  ).toBe("AWAITING_REVIEW");
  expect(
    (
      await reviewProof(
        published.id,
        ids.peer,
        circle.id,
        { decision: "APPROVED", note: "Looks good." },
        reviewTime,
      )
    ).proofStatus,
  ).toBe("APPROVED");
  expect(
    await prisma.notification.count({
      where: { entityId: published.id, kind: "PROOF_SUBMITTED" },
    }),
  ).toBe(1);
  await expect(
    submitProof(
      open.id,
      ids.owner,
      circle.id,
      [await media(ids.owner, circle.id)],
      null,
      now,
    ),
  ).rejects.toThrow("submission window");
});

test("reconciliation drains multiple batches and never duplicates missed activity", async () => {
  const circle = await prisma.circle.create({
    data: { slug: `batches-${randomUUID()}`, name: "Batches" },
  });
  const createdAt = new Date(now.getTime() - 86_400_000);
  await prisma.commitment.createMany({
    data: Array.from({ length: 31 }, (_, index) => ({
      userId: ids.owner,
      circleId: circle.id,
      day: requireDateKey("2026-09-07"),
      createdAt,
      dueAt: now,
      title: `Task ${index}`,
      status: "OPEN" as const,
    })),
  });
  const firstBatch = await reconcileMissedTasks(circle.id, now);
  expect(firstBatch.count).toBe(25);
  expect(firstBatch.hasMore).toBe(true);
  const secondBatch = await reconcileMissedTasks(circle.id, now);
  expect(secondBatch.count).toBe(6);
  expect(secondBatch.hasMore).toBe(false);
  expect((await reconcileMissedTasks(circle.id, now)).count).toBe(0);
  expect(
    await prisma.activityEvent.count({
      where: { circleId: circle.id, kind: "TASK_MISSED" },
    }),
  ).toBe(31);
});

test("inbox rows commit with mutations and roll back with a failed transaction", async () => {
  const { createNotificationAndPush, withNotifications } = await import(
    "@/lib/notifications"
  );
  const posted = await proof();
  const submitted = await prisma.notification.findUnique({
    where: { dedupeKey: `proof:${posted.id}:${ids.peer}` },
  });
  expect(submitted?.kind).toBe("PROOF_SUBMITTED");
  const review = await reviewProof(
    posted.id,
    ids.peer,
    ids.circle,
    { decision: "APPROVED", note: "Looks good." },
    now,
  );
  expect(
    (
      await prisma.notification.findUnique({
        where: { dedupeKey: `review:${review.id}:${ids.owner}` },
      })
    )?.kind,
  ).toBe("PROOF_APPROVED");
  const reply = await createSocialReply(ids.peer, ids.circle, {
    targetType: "PROOF",
    targetId: posted.id,
    body: "A comment with an inbox entry",
  });
  expect(
    (
      await prisma.notification.findUnique({
        where: { dedupeKey: `reply:${reply.id}:${ids.owner}` },
      })
    )?.kind,
  ).toBe("REPLY_POSTED");

  const dedupeKey = `rollback:${randomUUID()}`;
  await expect(
    withNotifications(async (_tx, context) => {
      await createNotificationAndPush(
        {
          recipientId: ids.owner,
          actorId: ids.peer,
          circleId: ids.circle,
          kind: "REPLY_POSTED",
          title: "Should roll back",
          body: "Test",
          dedupeKey,
        },
        context,
      );
      expect(context.pushes).toHaveLength(1);
      throw new Error("Mutation failed");
    }),
  ).rejects.toThrow("Mutation failed");
  expect(
    await prisma.notification.findUnique({ where: { dedupeKey } }),
  ).toBeNull();
});

test("task thresholds never grow and preserve departed reviewers' approvals", async () => {
  const circleId = `fixed-${randomUUID()}`;
  const users = Array.from({ length: 8 }, () => `fixed-user-${randomUUID()}`);
  await prisma.user.createMany({
    data: users.map((id) => ({ id, email: `${id}@example.invalid`, name: id })),
  });
  await prisma.circle.create({
    data: { id: circleId, slug: circleId, name: "Fixed requirements" },
  });
  await prisma.membership.createMany({
    data: users.slice(0, 4).map((userId, index) => ({
      userId,
      circleId,
      role: index === 0 ? "OWNER" : "MEMBER",
    })),
  });
  const commitment = await task(users[0], circleId);
  expect(commitment.requiredApprovals).toBe(3);
  await prisma.membership.createMany({
    data: users.slice(4).map((userId) => ({ userId, circleId })),
  });
  const largerTask = await task(users[0], circleId);
  expect(largerTask.requiredApprovals).toBe(7);
  const posted = await submitProof(
    commitment.id,
    users[0],
    circleId,
    [await media(users[0], circleId)],
    null,
    now,
  );
  await reviewProof(
    posted.id,
    users[1],
    circleId,
    { decision: "APPROVED", note: "Looks good." },
    now,
  );
  const { removeCircleMember } = await import("@/lib/circles");
  await removeCircleMember(users[1], circleId, users[0]);
  expect(
    (
      await prisma.commitment.findUniqueOrThrow({
        where: { id: commitment.id },
      })
    ).status,
  ).toBe("AWAITING_REVIEW");
  const feed = await getFeedPage({
    circleId,
    viewerId: users[2],
    pendingOnly: true,
  });
  expect(feed.items.find((p) => p.id === posted.id)).toMatchObject({
    approvalCount: 1,
    requiredApprovals: 3,
  });
  // New members never raise the target: the original three still suffice.
  for (const [reviewer, status] of [
    [users[2], "PENDING"],
    [users[3], "APPROVED"],
  ] as const)
    expect(
      (
        await reviewProof(
          posted.id,
          reviewer,
          circleId,
          { decision: "APPROVED", note: "Looks good." },
          now,
        )
      ).proofStatus,
    ).toBe(status);
  await removeCircleMember(users[3], circleId, users[0]);
  expect(
    (
      await prisma.commitment.findUniqueOrThrow({
        where: { id: largerTask.id },
      })
    ).requiredApprovals,
  ).toBe(5);
});

test("a late challenge reopens an on-time task and permits replacement proof", async () => {
  const { queueProof } = await import("@/lib/pending-proof");
  const posted = await proof();
  const later = new Date(now.getTime() + 200 * 86_400_000);
  expect(
    (
      await reviewProof(
        posted.id,
        ids.peer,
        ids.circle,
        { decision: "CHALLENGED", note: "Need a clearer photo" },
        new Date(posted.submittedAt.getTime() + 23 * 3_600_000),
      )
    ).proofStatus,
  ).toBe("CHALLENGED");
  await reconcileMissedTasks(ids.circle, later);
  expect(
    (
      await prisma.commitment.findUniqueOrThrow({
        where: { id: posted.commitmentId },
      })
    ).status,
  ).toBe("OPEN");
  const queued = await queueProof(
    posted.commitmentId,
    ids.owner,
    ids.circle,
    [await media()],
    null,
    later,
  );
  const replacement = await submitProof(
    posted.commitmentId,
    ids.owner,
    ids.circle,
    queued.mediaIds,
    null,
    later,
    queued.id,
  );
  expect(replacement.isLate).toBe(false);
  expect(
    (
      await reviewProof(
        replacement.id,
        ids.peer,
        ids.circle,
        { decision: "APPROVED", note: "Looks good." },
        replacement.submittedAt,
      )
    ).proofStatus,
  ).toBe("APPROVED");
});

test("bucket ideas become opt-in dated plans, resist stale RSVPs, and confirm only actual participants", async () => {
  const {
    proposeBucketItem,
    planBucketItem,
    voteOnBucketItem,
    requestBucketItemCompletion,
  } = await import("@/lib/bucket-list");
  const { getBucketItem, countBucketVotesAwaiting } = await import(
    "@/lib/bucket-list-data"
  );
  const { removeCircleMember } = await import("@/lib/circles");
  const circleId = `plans-${randomUUID()}`;
  const people = Array.from({ length: 8 }, () => `planner-${randomUUID()}`);
  await prisma.user.createMany({
    data: people.map((id) => ({
      id,
      email: `${id}@example.invalid`,
      name: id,
    })),
  });
  await prisma.circle.create({
    data: { id: circleId, slug: circleId, name: "Topgolf" },
  });
  await prisma.membership.createMany({
    data: people.map((userId, index) => ({
      userId,
      circleId,
      role: index === 0 ? ("OWNER" as const) : ("MEMBER" as const),
    })),
  });
  const idea = await proposeBucketItem(
    people[0],
    circleId,
    { circleId, title: "Topgolf" },
    now,
  );
  expect(idea.status).toBe("PROPOSED");
  const when = new Date(now.getTime() + 86_400_000);
  const settings = {
    scheduledFor: when.toISOString(),
    minimumParticipants: 3,
    everyoneRequired: false,
    planVersion: 0,
  };
  await expect(
    planBucketItem(idea.id, people[1], circleId, settings, now),
  ).rejects.toThrow("proposer");
  await planBucketItem(idea.id, people[0], circleId, settings, now);
  await expect(
    voteOnBucketItem(
      idea.id,
      people[1],
      circleId,
      { stage: "RSVP", inFavor: true, planVersion: 0 },
      now,
    ),
  ).rejects.toThrow("changed");
  for (const userId of people.slice(0, 7))
    await voteOnBucketItem(
      idea.id,
      userId,
      circleId,
      { stage: "RSVP", inFavor: true, planVersion: 1 },
      now,
    );
  await voteOnBucketItem(
    idea.id,
    people[7],
    circleId,
    { stage: "RSVP", inFavor: false, planVersion: 1 },
    now,
  );
  expect((await getBucketItem(circleId, idea.id, people[7]))?.item.status).toBe(
    "ACTIVE",
  );
  // Rescheduling clears RSVPs, not interest, and old browser actions cannot carry over.
  await planBucketItem(
    idea.id,
    people[0],
    circleId,
    { ...settings, planVersion: 1 },
    now,
  );
  const fresh = (await getBucketItem(circleId, idea.id, people[0]))?.item;
  expect(fresh).toMatchObject({
    stage: "RSVP",
    myVote: null,
    status: "PROPOSED",
    planVersion: 2,
  });
  for (const userId of people.slice(0, 3))
    await voteOnBucketItem(
      idea.id,
      userId,
      circleId,
      { stage: "RSVP", inFavor: true, planVersion: 2 },
      now,
    );
  // Dropping below the minimum reopens attendance, and people can rejoin.
  await voteOnBucketItem(
    idea.id,
    people[2],
    circleId,
    { stage: "RSVP", inFavor: false, planVersion: 2 },
    now,
  );
  expect((await getBucketItem(circleId, idea.id, people[0]))?.item.status).toBe(
    "PROPOSED",
  );
  await voteOnBucketItem(
    idea.id,
    people[2],
    circleId,
    { stage: "RSVP", inFavor: true, planVersion: 2 },
    now,
  );
  await expect(
    requestBucketItemCompletion(
      idea.id,
      people[7],
      circleId,
      { planVersion: 2, participantIds: people.slice(0, 2) },
      when,
    ),
  ).rejects.toThrow("someone going");
  // Third RSVP was a no-show. Only two actual attendees need to confirm.
  await requestBucketItemCompletion(
    idea.id,
    people[0],
    circleId,
    { planVersion: 2, participantIds: people.slice(0, 2) },
    when,
  );
  expect(await countBucketVotesAwaiting(circleId, people[7])).toBe(0);
  await expect(
    voteOnBucketItem(
      idea.id,
      people[7],
      circleId,
      { stage: "COMPLETION", inFavor: true, planVersion: 2 },
      when,
    ),
  ).rejects.toThrow("participants");
  await removeCircleMember(people[1], circleId, people[0]);
  expect((await getBucketItem(circleId, idea.id, people[0]))?.item.status).toBe(
    "ACTIVE",
  );
  // Removing a member must not silently finish the vote. Rejoining can finish it.
  await prisma.membership.create({ data: { userId: people[1], circleId } });
  expect(
    (
      await voteOnBucketItem(
        idea.id,
        people[1],
        circleId,
        { stage: "COMPLETION", inFavor: true, planVersion: 2 },
        when,
      )
    ).status,
  ).toBe("COMPLETED");

  const all = await proposeBucketItem(
    people[0],
    circleId,
    { circleId, title: "Everyone trip" },
    now,
  );
  await planBucketItem(
    all.id,
    people[0],
    circleId,
    { ...settings, everyoneRequired: true },
    now,
  );
  for (const userId of people.slice(0, 7))
    await voteOnBucketItem(
      all.id,
      userId,
      circleId,
      { stage: "RSVP", inFavor: true, planVersion: 1 },
      now,
    );
  await removeCircleMember(people[7], circleId, people[0]);
  expect((await getBucketItem(circleId, all.id, people[0]))?.item.status).toBe(
    "PROPOSED",
  );
  await planBucketItem(
    all.id,
    people[0],
    circleId,
    { ...settings, everyoneRequired: true, planVersion: 1 },
    now,
  );
  expect(
    (await getBucketItem(circleId, all.id, people[0]))?.item.requiredMemberIds,
  ).toHaveLength(7);
});
