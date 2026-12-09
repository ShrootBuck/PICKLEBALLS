import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use bun run test:integration with disposable Postgres.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { mentionCandidates, normalizeMentions } = await import(
  "@/lib/mention-access"
);
const { mentionToken, readMentions } = await import("@/lib/mentions");
const { setCheckIn, createCommitment, submitProof } = await import(
  "@/lib/tasks"
);
const { reviewPost } = await import("@/lib/post-approvals");
const { proposeBucketItem } = await import("@/lib/bucket-list");
const { deleteContent } = await import("@/lib/deletions");
const { createSocialReply, updateSocialReply } = await import(
  "@/lib/social-replies"
);
const { directInbox, sendDirectMessage } = await import(
  "@/lib/direct-messages"
);
const { createStreak, addStreakEntry, removeStreakEntry } = await import(
  "@/lib/streaks"
);
const { dateKey } = await import("@/lib/time");
const prisma = getPrisma();
const circleId = "mention-circle";
const other = "mention-other";
const actor = "mention-actor";
const owner = "mention-owner";
const peer = "mention-peer";
const late = "mention-late";
const outsider = "mention-outsider";
const tag = (id: string, circle = circleId) =>
  mentionToken({ id, name: id, circleId: circle });

beforeAll(async () => {
  await prisma.user.createMany({
    data: [actor, owner, peer, late, outsider].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  await prisma.circle.createMany({
    data: [circleId, other].map((id) => ({ id, name: id, slug: id })),
  });
  await prisma.membership.createMany({
    data: [actor, owner, peer, late]
      .map((userId) => ({ userId, circleId }))
      .concat([{ userId: outsider, circleId: other }]),
  });
});
afterAll(async () => {
  await prisma.$disconnect();
});

test("suggestions and normalization enforce circle and private chat audiences", async () => {
  expect(
    (await mentionCandidates(actor, { circleId }))
      .map((person) => person.id)
      .sort(),
  ).toEqual([actor, owner, peer, late].sort());
  await expect(mentionCandidates(outsider, { circleId })).rejects.toThrow(
    "Circle not found",
  );
  const inbox = await directInbox(actor, circleId);
  const chat = inbox.find((item) => item.person?.id === peer);
  if (!chat) throw new Error("Expected the peer's DM in the inbox.");
  expect(
    (await mentionCandidates(actor, { conversationId: chat.id }))
      .map((person) => person.id)
      .sort(),
  ).toEqual([actor, peer]);
  await expect(
    mentionCandidates(owner, { conversationId: chat.id }),
  ).rejects.toThrow("Conversation not found");
  const normalized = await prisma.$transaction((tx) =>
    normalizeMentions(
      `${mentionToken({ id: peer, name: "Spoofed name", circleId: other })} ${tag(outsider, other)}`,
      actor,
      { circleId },
      tx,
      500,
    ),
  );
  expect(normalized).toBe(`${tag(peer)} @${outsider}`);
  const message = await sendDirectMessage(actor, chat.id, {
    body: `${tag(peer)} ${tag(owner)}`,
    clientId: randomUUID(),
  });
  expect(readMentions(message.body).map((mention) => mention.userId)).toEqual([
    peer,
  ]);
  expect(
    await prisma.messagePushDelivery.count({
      where: { messageId: message.id },
    }),
  ).toBe(1);
  expect(
    await prisma.notification.count({ where: { entityId: message.id } }),
  ).toBe(0);
});

test("post mentions notify one eligible recipient and never self or outsiders", async () => {
  const body = `${tag(peer)} ${tag(peer)} ${tag(actor)} ${tag(outsider, other)}`;
  const result = await setCheckIn(actor, circleId, "YAY", body);
  const alerts = await prisma.notification.findMany({
    where: { entityId: result.update.id },
  });
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toMatchObject({ recipientId: peer, kind: "MENTIONED" });
  expect(alerts[0].body).not.toContain("/members/");
  expect(alerts[0].data).toMatchObject({
    url: `/posts/check-in/${result.update.id}?circle=${circleId}`,
  });
});

test("reply mentions deduplicate owner alerts, add nonparticipants, and only ping new edit targets", async () => {
  const post = await setCheckIn(owner, circleId, "YAY", "hello");
  const reply = await createSocialReply(actor, circleId, {
    targetType: "POST",
    targetId: post.update.id,
    body: `${tag(owner)} ${tag(peer)} ${tag(peer)}`,
  });
  let alerts = await prisma.notification.findMany({
    where: { dedupeKey: { startsWith: `reply:${reply.id}:` } },
  });
  expect(alerts.map((alert) => alert.recipientId).sort()).toEqual(
    [owner, peer].sort(),
  );
  expect(alerts.every((alert) => alert.kind === "MENTIONED")).toBe(true);
  const body = `${reply.body} and ${tag(late)}`;
  await updateSocialReply(reply.id, actor, circleId, { body });
  await updateSocialReply(reply.id, actor, circleId, { body: `${body}!` });
  alerts = await prisma.notification.findMany({
    where: { dedupeKey: { startsWith: `reply:${reply.id}:` } },
  });
  expect(alerts.map((alert) => alert.recipientId).sort()).toEqual(
    [owner, peer, late].sort(),
  );
  expect(
    alerts.find((alert) => alert.recipientId === late)?.data,
  ).toMatchObject({
    url: `/posts/check-in/${post.update.id}?circle=${circleId}#reply-${reply.id}`,
  });
  await deleteContent("reply", reply.id, actor, circleId);
  expect(
    await prisma.notification.count({
      where: { dedupeKey: { startsWith: `reply:${reply.id}:` } },
    }),
  ).toBe(0);
});

test("private streak notes never notify, shared notes do", async () => {
  for (const visibility of ["PRIVATE", "CIRCLE"] as const) {
    const streak = await createStreak(actor, circleId, {
      circleId,
      title: "Read",
      kind: "BUILD",
      visibility,
    });
    const result = await addStreakEntry(streak.id, actor, circleId, {
      action: "log",
      day: dateKey("America/Phoenix"),
      note: tag(peer),
      timeZone: "America/Phoenix",
    });
    const alerts = await prisma.notification.findMany({
      where: { entityId: streak.id, kind: "MENTIONED" },
    });
    expect(alerts).toHaveLength(visibility === "PRIVATE" ? 0 : 1);
    if (visibility === "CIRCLE")
      expect(alerts[0].data).toMatchObject({
        url: `/streaks/${streak.id}?circle=${circleId}#entry-${result.entry?.id}`,
      });
    if (result.entry) {
      await removeStreakEntry(streak.id, result.entry.id, actor, circleId);
      expect(
        await prisma.notification.count({
          where: { entityId: streak.id, kind: "MENTIONED" },
        }),
      ).toBe(0);
    }
  }
});

test("proof captions and review notes notify mentioned members without duplicate activity alerts", async () => {
  const task = await createCommitment(owner, circleId, {
    title: "Finish practice",
  });
  const mediaId = `i_${randomUUID()}`;
  await prisma.mediaUpload.create({
    data: {
      id: mediaId,
      ownerId: owner,
      circleId,
      mimeType: "image/png",
      sizeBytes: 100,
      objectKey: mediaId,
      ready: true,
    },
  });
  const proof = await submitProof(
    task.id,
    owner,
    circleId,
    [mediaId],
    tag(peer),
  );
  const proofAlerts = await prisma.notification.findMany({
    where: { entityId: proof.id, recipientId: peer },
  });
  expect(proofAlerts).toHaveLength(1);
  expect(proofAlerts[0].title).toContain("mentioned you");
  await reviewPost(actor, circleId, {
    id: proof.id,
    revision: 0,
    decision: "APPROVED",
    note: `${tag(owner)} ${tag(late)}`,
  });
  // A verdict is a comment, so its mentions notify like one.
  const reviewAlerts = await prisma.notification.findMany({
    where: {
      entityId: proof.id,
      kind: "MENTIONED",
      dedupeKey: { startsWith: "reply:" },
    },
  });
  expect(reviewAlerts.map((alert) => alert.recipientId).sort()).toEqual(
    [owner, late].sort(),
  );
});

test("retired bucket list activity keeps mention text without sending alerts", async () => {
  const bucket = await proposeBucketItem(actor, circleId, {
    circleId,
    title: "Saturday games",
    details: tag(peer),
  });
  const stored = await prisma.bucketItem.findUniqueOrThrow({
    where: { id: bucket.id },
  });
  const bucketAlerts = await prisma.notification.findMany({
    where: { entityId: bucket.id, recipientId: peer },
  });
  expect(
    readMentions(stored.details ?? "").map((mention) => mention.userId),
  ).toEqual([peer]);
  expect(bucketAlerts).toHaveLength(0);
});
