import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error(
    "Run with bun run test:integration, using disposable Postgres.",
  );
mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const id = headers.get("x-test-user");
        return id ? { user: { id } } : null;
      },
    },
  },
}));
const { getPrisma } = await import("@/lib/prisma");
const { createCommitment, submitProof } = await import("@/lib/tasks");
const { reviewPost } = await import("@/lib/post-approvals");
const reviewProof = (
  id: string,
  reviewerId: string,
  circleId: string,
  input: {
    decision: "APPROVED" | "CHALLENGED";
    note: string;
    mediaIds?: string[];
  },
) => reviewPost(reviewerId, circleId, { id, revision: 0, ...input });
const { authorizedMedia } = await import("@/lib/media-access");
const { deleteContent, deleteOwnAccount } = await import("@/lib/deletions");
const db = getPrisma();
const circle = "review-media-circle",
  other = "review-media-other";
const owner = "review-media-owner",
  reviewer = "review-media-reviewer",
  outsider = "review-media-outsider";
const headers = (id: string, active = circle) =>
  new Headers({ "x-test-user": id, cookie: `pb_active_circle=${active}` });
beforeAll(async () => {
  await db.user.createMany({
    data: [owner, reviewer, outsider].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  await db.circle.createMany({
    data: [circle, other].map((id) => ({ id, slug: id, name: id })),
  });
  await db.membership.createMany({
    data: [
      { userId: owner, circleId: circle },
      { userId: reviewer, circleId: circle },
      { userId: outsider, circleId: other },
    ],
  });
});
afterAll(async () => {
  await db.circle.deleteMany({ where: { id: { in: [circle, other] } } });
  await db.user.deleteMany({
    where: { id: { in: [owner, reviewer, outsider] } },
  });
  await db.$disconnect();
});
async function media(
  user = reviewer,
  scope = circle,
  ready = true,
  video = false,
) {
  const id = `${video ? "v" : "i"}_${randomUUID()}`;
  await db.mediaUpload.create({
    data: {
      id,
      ownerId: user,
      circleId: scope,
      ready,
      mimeType: video ? "video/mp4" : "image/png",
      sizeBytes: 100,
      objectKey: id,
    },
  });
  return id;
}
async function proof() {
  const task = await createCommitment(owner, circle, {
    title: "Review attachment test",
  });
  return submitProof(task.id, owner, circle, [await media(owner)], null);
}
for (const decision of ["APPROVED", "CHALLENGED"] as const) {
  test(`${decision} publishes photo/video attachments in the verdict, authorizes members and cleans up on deletion`, async () => {
    const posted = await proof();
    const mediaIds = [await media(), await media(reviewer, circle, true, true)];
    const review = await reviewProof(posted.id, reviewer, circle, {
      decision,
      note: "See the attached work.",
      mediaIds,
    });
    // The verdict is a comment on the post, carrying the attachments.
    const verdict = await db.socialReply.findUniqueOrThrow({
      where: { id: review.replyId },
    });
    expect(verdict.postId).toBe(posted.id);
    expect(verdict.reviewDecision).toBe(decision);
    expect(verdict.mediaIds).toEqual(mediaIds);
    for (const id of mediaIds) {
      expect(
        (await db.mediaUpload.findUniqueOrThrow({ where: { id } })).claimed,
      ).toBe(true);
      expect((await authorizedMedia(headers(owner), id))?.id).toBe(id);
      expect(await authorizedMedia(headers(outsider, other), id)).toBeNull();
      expect(await authorizedMedia(new Headers(), id)).toBeNull();
    }
    await deleteContent("post", posted.id, owner, circle);
    expect(
      await db.mediaUpload.count({ where: { id: { in: mediaIds } } }),
    ).toBe(0);
    expect(
      await db.objectDeletion.count({ where: { key: { in: mediaIds } } }),
    ).toBe(2);
  });
}
test("invalid attachment sets roll back all claims and leave proof reviewable", async () => {
  const posted = await proof();
  const valid = await media();
  const foreignOwner = await media(owner);
  const foreignCircle = await media(reviewer, other);
  const unready = await media(reviewer, circle, false);
  const claimed = await media();
  await db.mediaUpload.update({
    where: { id: claimed },
    data: { claimed: true },
  });
  for (const invalid of [
    foreignOwner,
    foreignCircle,
    unready,
    claimed,
    `i_${randomUUID()}`,
  ]) {
    await expect(
      reviewProof(posted.id, reviewer, circle, {
        decision: "CHALLENGED",
        note: "Evidence",
        mediaIds: [valid, invalid],
      }),
    ).rejects.toThrow();
    expect(
      (await db.mediaUpload.findUniqueOrThrow({ where: { id: valid } }))
        .claimed,
    ).toBe(false);
    expect(await db.postApproval.count({ where: { postId: posted.id } })).toBe(
      0,
    );
    expect(
      (await db.post.findUniqueOrThrow({ where: { id: posted.id } }))
        .reviewStatus,
    ).toBe("PENDING");
  }
  for (const mediaIds of [
    [valid, valid],
    Array.from({ length: 11 }, () => `i_${randomUUID()}`),
  ])
    await expect(
      reviewProof(posted.id, reviewer, circle, {
        decision: "APPROVED",
        note: "Evidence",
        mediaIds,
      }),
    ).rejects.toThrow();
  await reviewProof(posted.id, reviewer, circle, {
    decision: "APPROVED",
    note: "Evidence",
    mediaIds: [valid],
  });
});
test("legacy text-only reviews still default to no attachments", async () => {
  const posted = await proof();
  const review = await reviewProof(posted.id, reviewer, circle, {
    decision: "APPROVED",
    note: "All there.",
  });
  expect(
    (await db.socialReply.findUniqueOrThrow({ where: { id: review.replyId } }))
      .mediaIds,
  ).toEqual([]);
});

test("account deletion erases review attachments but retains the shared verdict", async () => {
  const posted = await proof();
  const id = await media();
  const review = await reviewProof(posted.id, reviewer, circle, {
    decision: "APPROVED",
    note: "Personal evidence",
    mediaIds: [id],
  });
  const sessionId = randomUUID();
  await db.session.create({
    data: {
      id: sessionId,
      userId: reviewer,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  await deleteOwnAccount(reviewer, sessionId, "DELETE");
  const retained = await db.postApproval.findFirstOrThrow({
    where: { postId: posted.id },
  });
  expect(retained.decision).toBe("APPROVED");
  expect(retained.reviewerId).toBeNull();
  expect(retained.note).toBe("");
  // The written verdict goes with the account; the counted approval stays.
  expect(await db.socialReply.count({ where: { id: review.replyId } })).toBe(0);
  expect(await db.mediaUpload.findUnique({ where: { id } })).toBeNull();
  expect(await db.taskProof.count({ where: { id: posted.id } })).toBe(1);
});
