import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { DirectMessageItem } from "@/lib/direct-message-types";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error(
    "Run with bun run test:integration. This suite requires disposable Postgres.",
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
const {
  sendPollMessage,
  voteOnPoll,
  closePoll,
  directThread,
  deleteDirectMessage,
  sendDirectMessage,
} = await import("@/lib/direct-messages");
const { deleteOwnAccount } = await import("@/lib/deletions");
const prisma = getPrisma();
function getPoll(message: DirectMessageItem) {
  assert.ok(message.poll);
  return message.poll;
}
const a = "poll-a",
  b = "poll-b",
  c = "poll-c",
  outsider = "poll-outsider";
const circle = "poll-circle",
  group = "poll-group",
  other = "poll-other",
  direct = "poll-direct";
const input = (multiple = false) => ({
  clientId: randomUUID(),
  poll: {
    question: "When should we study?",
    options: ["Friday", "Saturday", "Sunday"],
    multiple,
  },
});
beforeAll(async () => {
  await prisma.user.createMany({
    data: [a, b, c, outsider].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  await prisma.circle.createMany({
    data: [circle, other].map((id) => ({ id, name: id, slug: id })),
  });
  await prisma.membership.createMany({
    data: [a, b, c].map((userId) => ({ userId, circleId: circle })),
  });
  await prisma.membership.create({ data: { userId: a, circleId: other } });
  await prisma.directConversation.createMany({
    data: [
      { id: group, circleId: circle },
      { id: other, circleId: other },
      { id: direct, userAId: a, userBId: b },
    ],
  });
});
afterAll(async () => {
  await prisma.$disconnect();
});

test("poll creation is group-only, membership-gated and idempotent, with a text fallback and push deliveries", async () => {
  await expect(sendPollMessage(a, direct, input())).rejects.toThrow(
    "circle chats",
  );
  await expect(sendPollMessage(outsider, group, input())).rejects.toThrow(
    "not found",
  );
  const request = input();
  const [first, retry] = await Promise.all([
    sendPollMessage(a, group, request),
    sendPollMessage(a, group, request),
  ]);
  expect(first.id).toBe(retry.id);
  expect(first.poll?.options.map((option) => option.label)).toEqual(
    request.poll.options,
  );
  expect(first.body).toContain("1. Friday");
  expect(
    await prisma.messagePoll.count({ where: { messageId: first.id } }),
  ).toBe(1);
  expect(
    await prisma.messagePushDelivery.count({ where: { messageId: first.id } }),
  ).toBe(2);
});

test("single-choice votes replace atomically, can be removed, and arrive in revision catch-up", async () => {
  const poll = await sendPollMessage(a, group, input());
  const [one, two] = getPoll(poll).options;
  await expect(
    voteOnPoll(b, group, poll.id, { optionIds: [one.id, two.id] }),
  ).rejects.toThrow("valid options");
  await voteOnPoll(b, group, poll.id, { optionIds: [one.id] });
  const changed = await voteOnPoll(b, group, poll.id, { optionIds: [two.id] });
  expect(getPoll(changed).options[0].voters).toEqual([]);
  expect(getPoll(changed).options[1].voters.map((voter) => voter.id)).toEqual([
    b,
  ]);
  expect(
    (await voteOnPoll(b, group, poll.id, { optionIds: [two.id] })).revision,
  ).toBe(changed.revision);
  const delta = await directThread(c, group, { sinceRevision: poll.revision });
  expect(
    delta.messages.find((message) => message.id === poll.id)?.poll,
  ).toEqual(changed.poll);
  const cleared = await voteOnPoll(b, group, poll.id, { optionIds: [] });
  expect(getPoll(cleared).options.flatMap((option) => option.voters)).toEqual(
    [],
  );
  expect(cleared.sequence).toBe(poll.sequence);
});

test("multiple answers and concurrent voters preserve everyone's choices without duplicate votes", async () => {
  const poll = await sendPollMessage(a, group, input(true));
  const [one, two] = getPoll(poll).options;
  await Promise.all([
    voteOnPoll(a, group, poll.id, { optionIds: [one.id, two.id] }),
    voteOnPoll(b, group, poll.id, { optionIds: [two.id] }),
    voteOnPoll(c, group, poll.id, { optionIds: [one.id] }),
  ]);
  const result = (await directThread(a, group)).messages.find(
    (message) => message.id === poll.id,
  );
  assert.ok(result);
  expect(
    getPoll(result).options.map((option) =>
      option.voters.map((voter) => voter.id).sort(),
    ),
  ).toEqual([[a, c], [a, b], []]);
  await expect(
    voteOnPoll(a, group, poll.id, { optionIds: [one.id, one.id] }),
  ).rejects.toThrow("valid options");
});

test("foreign options, conversations, removed members and non-creators cannot mutate a poll", async () => {
  const poll = await sendPollMessage(a, group, input());
  const foreign = await sendPollMessage(a, other, input());
  const optionIds = [getPoll(poll).options[0].id];
  await expect(
    voteOnPoll(a, group, poll.id, {
      optionIds: [getPoll(foreign).options[0].id],
    }),
  ).rejects.toThrow("valid options");
  await expect(voteOnPoll(a, other, poll.id, { optionIds })).rejects.toThrow(
    "not found",
  );
  await expect(
    voteOnPoll(outsider, group, poll.id, { optionIds }),
  ).rejects.toThrow("not found");
  await expect(closePoll(b, group, poll.id)).rejects.toThrow(
    "Only the creator",
  );
  await prisma.membership.delete({
    where: { userId_circleId: { userId: c, circleId: circle } },
  });
  await expect(voteOnPoll(c, group, poll.id, { optionIds })).rejects.toThrow(
    "not found",
  );
  await prisma.membership.create({ data: { userId: c, circleId: circle } });
  const normal = await sendDirectMessage(a, group, {
    clientId: randomUUID(),
    body: "Normal message",
  });
  await expect(voteOnPoll(b, group, normal.id, { optionIds })).rejects.toThrow(
    "not found",
  );
});

test("closing races safely with voting, preserves results, and is idempotent", async () => {
  const poll = await sendPollMessage(a, group, input());
  const optionIds = [getPoll(poll).options[0].id];
  await Promise.allSettled([
    voteOnPoll(b, group, poll.id, { optionIds }),
    closePoll(a, group, poll.id),
  ]);
  const closed = await closePoll(a, group, poll.id);
  expect(getPoll(closed).closedAt).not.toBeNull();
  await expect(voteOnPoll(c, group, poll.id, { optionIds })).rejects.toThrow(
    "closed",
  );
  await expect(
    voteOnPoll(b, group, poll.id, { optionIds: [] }),
  ).rejects.toThrow("closed");
  expect((await closePoll(a, group, poll.id)).revision).toBe(closed.revision);
});

test("deleting a poll removes options and votes while preserving an unrelated message", async () => {
  const poll = await sendPollMessage(a, group, input());
  const keep = await sendPollMessage(b, group, input());
  await voteOnPoll(b, group, poll.id, {
    optionIds: [getPoll(poll).options[0].id],
  });
  const deleted = await deleteDirectMessage(a, group, poll.id);
  expect(deleted.poll).toBeNull();
  expect(deleted.deletedAt).not.toBeNull();
  expect(
    await prisma.messagePollOption.count({ where: { pollId: poll.id } }),
  ).toBe(0);
  await expect(
    voteOnPoll(b, group, poll.id, { optionIds: [] }),
  ).rejects.toThrow("not found");
  expect(
    await prisma.messagePoll.count({ where: { messageId: keep.id } }),
  ).toBe(1);
});

test("poll HTTP routes require sign-in and same-origin, and return private responses", async () => {
  const { POST } = await import("@/app/api/messages/[id]/polls/route");
  const { PUT, PATCH } = await import(
    "@/app/api/messages/[id]/[messageId]/poll/route"
  );
  const url = `http://localhost:3317/api/messages/${group}/polls`;
  const context = { params: Promise.resolve({ id: group }) };
  const request = (user?: string, origin = "http://localhost:3317") =>
    new Request(url, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        ...(user ? { "x-test-user": user } : {}),
      },
      body: JSON.stringify(input()),
    });
  expect((await POST(request(), context)).status).toBe(401);
  expect(
    (await POST(request(a, "https://elsewhere.invalid"), context)).status,
  ).toBe(403);
  const response = await POST(request(a), context);
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const { message } = await response.json();
  const target = {
    params: Promise.resolve({ id: group, messageId: message.id }),
  };
  const mutation = (
    method: string,
    user: string,
    origin: string,
    body?: unknown,
  ) =>
    new Request(`${url}/${message.id}`, {
      method,
      headers: {
        "x-test-user": user,
        origin,
        "content-type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  expect(
    (
      await PUT(
        mutation("PUT", b, "https://elsewhere.invalid", { optionIds: [] }),
        target,
      )
    ).status,
  ).toBe(403);
  expect(
    (await PATCH(mutation("PATCH", b, "http://localhost:3317"), target)).status,
  ).toBe(403);
  expect(
    (
      await PUT(
        mutation("PUT", b, "http://localhost:3317", {
          optionIds: [message.poll.options[0].id],
        }),
        target,
      )
    ).status,
  ).toBe(200);
  expect(
    (await PATCH(mutation("PATCH", a, "http://localhost:3317"), target)).status,
  ).toBe(200);
});

test("account deletion removes its polls and votes and revises other members' poll results", async () => {
  const own = await sendPollMessage(c, group, input());
  const shared = await sendPollMessage(a, group, input());
  const voted = await voteOnPoll(c, group, shared.id, {
    optionIds: [getPoll(shared).options[0].id],
  });
  const session = await prisma.session.create({
    data: {
      id: randomUUID(),
      token: randomUUID(),
      userId: c,
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  await deleteOwnAccount(c, session.id, "DELETE");
  const delta = await directThread(a, group, { sinceRevision: voted.revision });
  expect(
    delta.messages.find((message) => message.id === shared.id)?.poll?.options[0]
      .voters,
  ).toEqual([]);
  expect(
    delta.messages.find((message) => message.id === own.id)?.poll,
  ).toBeNull();
  expect(await prisma.messagePoll.count({ where: { messageId: own.id } })).toBe(
    0,
  );
});
