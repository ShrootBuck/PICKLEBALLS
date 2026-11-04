import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use bun run test:integration with disposable Postgres.");
mock.module("server-only", () => ({}));
const originalQueue = await import("@/lib/queue");
const enqueued: { name: string; data: unknown }[] = [];
mock.module("@/lib/queue", () => ({
  ...originalQueue,
  workerAvailable: () => true,
  usesLocalWorker: () => true,
  enqueueJob: async (name: string, data: unknown) => {
    enqueued.push({ name, data });
    return { id: randomUUID() };
  },
}));
const calls: { userId: string; circleId: string; context: string }[] = [];
let generate = async () => ({
  reply: "You have two open tasks. Start with the physics problem set.",
});
mock.module("@/lib/ai", () => ({
  generateZedReply: async (
    userId: string,
    circleId: string,
    context: string,
  ) => {
    calls.push({ userId, circleId, context });
    return generate();
  },
}));
const { getPrisma } = await import("@/lib/prisma");
const { directInbox, directThread, sendDirectMessage, deleteDirectMessage } =
  await import("@/lib/direct-messages");
const { mentionCandidates } = await import("@/lib/mention-access");
const { replyAsZed } = await import("@/lib/zed-replies");
const { dispatchZedReplies } = await import("@/lib/zed-dispatch");
const { zedUserId, zedMentionPerson } = await import("@/lib/zed");
const { mentionToken } = await import("@/lib/mentions");
const prisma = getPrisma();
const circleId = "zed-circle";
const other = "zed-other";
const actor = "zed-actor";
const peer = "zed-peer";
const outsider = "zed-outsider";
let chat = "";
let dm = "";
let self = "";
const oldKey = process.env.OPENROUTER_API_KEY;
const send = (
  body = "@Zed what should we work on?",
  conversation = chat,
  clientId = randomUUID(),
) => sendDirectMessage(actor, conversation, { body, clientId });

beforeAll(async () => {
  process.env.OPENROUTER_API_KEY = "test-only";
  await prisma.user.createMany({
    data: [actor, peer, outsider].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  await prisma.circle.createMany({
    data: [circleId, other].map((id) => ({ id, name: id, slug: id })),
  });
  await prisma.membership.createMany({
    data: [
      { userId: actor, circleId },
      { userId: peer, circleId },
      { userId: outsider, circleId: other },
    ],
  });
  const inbox = await directInbox(actor, circleId);
  chat = inbox.find((row) => row.kind === "group")?.id ?? "";
  dm = inbox.find((row) => row.person?.id === peer)?.id ?? "";
  self = inbox.find((row) => row.kind === "direct" && row.isSelf)?.id ?? "";
  await prisma.commitment.createMany({
    data: [
      {
        id: "zed-task",
        title: "physics problem set",
        circleId,
        userId: actor,
        day: new Date(),
        dueAt: new Date(),
      },
      {
        id: "zed-task-2",
        title: "practice serves",
        circleId,
        userId: peer,
        day: new Date(),
        dueAt: new Date(),
      },
      {
        id: "zed-secret",
        title: "OTHER CIRCLE SECRET",
        circleId: other,
        userId: outsider,
        day: new Date(),
        dueAt: new Date(),
      },
    ],
  });
});
afterAll(async () => {
  if (oldKey === undefined) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = oldKey;
  await prisma.$disconnect();
});

test("only group chats offer Zed, and only explicit mentions enqueue work", async () => {
  expect(
    (await mentionCandidates(actor, { conversationId: chat })).some(
      (person) => person.id === zedUserId,
    ),
  ).toBe(true);
  for (const scope of [
    { conversationId: dm },
    { conversationId: self },
    { circleId },
  ])
    expect(
      (await mentionCandidates(actor, scope)).some(
        (person) => person.id === zedUserId,
      ),
    ).toBe(false);
  await expect(
    mentionCandidates(outsider, { conversationId: chat }),
  ).rejects.toThrow();
  await expect(
    sendDirectMessage(outsider, chat, {
      body: "@Zed spy",
      clientId: randomUUID(),
    }),
  ).rejects.toThrow();
  for (const [body, conversation] of [
    ["Zed is cool", chat],
    ["`@Zed`", chat],
    ["@Zed PRIVATE DM SECRET", dm],
    ["@Zed PRIVATE NOTE SECRET", self],
  ]) {
    const message = await send(body, conversation);
    expect(message.zedReply).toBeNull();
  }
});

test("one public reply per request, with scoped bounded context and normal delivery", async () => {
  const clientId = randomUUID();
  const body = `${mentionToken(zedMentionPerson(circleId))} What is our task status?`;
  const request = await send(body, chat, clientId);
  expect(request.zedReply?.status).toBe("PENDING");
  expect(
    enqueued.some(
      (job) =>
        job.name === "reply-as-zed" &&
        (job.data as { messageId: string }).messageId === request.id,
    ),
  ).toBe(true);
  expect((await send(body, chat, clientId)).id).toBe(request.id);
  await send("FUTURE MESSAGE MUST NOT BE IN THIS REQUEST");
  const before = calls.length;
  await Promise.all([replyAsZed(request.id), replyAsZed(request.id)]);
  expect(calls.length).toBe(before + 1);
  const call = calls.at(-1);
  if (!call) throw new Error("Expected a generation call");
  expect(call.circleId).toBe(circleId);
  expect(call.userId).toBe(actor);
  expect(call.context).toContain("physics problem set");
  expect(call.context).toContain('"OPEN":2');
  for (const secret of [
    "PRIVATE DM SECRET",
    "PRIVATE NOTE SECRET",
    "OTHER CIRCLE SECRET",
    "FUTURE MESSAGE MUST NOT BE IN THIS REQUEST",
  ])
    expect(call.context).not.toContain(secret);
  expect(call.context.length).toBeLessThan(65_000);
  const replies = await prisma.directMessage.findMany({
    where: { replyToId: request.id, senderId: zedUserId },
  });
  expect(replies).toHaveLength(1);
  expect(replies[0].conversationId).toBe(chat);
  expect(
    await prisma.messagePushDelivery.count({
      where: { messageId: replies[0].id },
    }),
  ).toBe(2);
  expect(await prisma.membership.count({ where: { userId: zedUserId } })).toBe(
    0,
  );
  const updates = await directThread(peer, chat, {
    sinceRevision: request.revision,
  });
  expect(
    updates.messages.find((m) => m.id === request.id)?.zedReply?.status,
  ).toBe("SUCCEEDED");
  expect(
    updates.messages.find((m) => m.id === replies[0].id)?.sender?.name,
  ).toBe("Zed");
  await replyAsZed(request.id);
  expect(calls.length).toBe(before + 1);
  const followUp = await sendDirectMessage(peer, chat, {
    body: "Thanks!",
    clientId: randomUUID(),
    replyToId: replies[0].id,
  });
  expect(followUp.zedReply).toBeNull();
});

test("provider failures and rate limits leave the human message intact with a retry hint", async () => {
  const success = generate;
  try {
    for (const error of ["provider returned secret body", "AI_RATE_LIMIT"]) {
      generate = async () => {
        throw new Error(error);
      };
      const request = await send();
      await replyAsZed(request.id);
      const result = await prisma.zedReply.findUniqueOrThrow({
        where: { messageId: request.id },
      });
      expect(result.status).toBe("FAILED");
      expect(result.errorCode).toBe(
        error === "AI_RATE_LIMIT" ? error : "GENERATION_FAILED",
      );
      expect(
        await prisma.directMessage.count({ where: { replyToId: request.id } }),
      ).toBe(0);
      expect(
        (
          await prisma.directMessage.findUniqueOrThrow({
            where: { id: request.id },
          })
        ).body,
      ).toContain("@Zed");
    }
  } finally {
    generate = success;
  }
});

test("deletion or leaving the circle during generation prevents publication", async () => {
  const success = generate;
  try {
    for (const remove of [false, true]) {
      const request = await send();
      generate = async () => {
        if (remove)
          await prisma.membership.delete({
            where: { userId_circleId: { userId: actor, circleId } },
          });
        else await deleteDirectMessage(actor, chat, request.id);
        return { reply: "This must never be posted" };
      };
      await replyAsZed(request.id);
      expect(
        (
          await prisma.zedReply.findUniqueOrThrow({
            where: { messageId: request.id },
          })
        ).status,
      ).toBe("CANCELLED");
      expect(
        await prisma.directMessage.count({ where: { replyToId: request.id } }),
      ).toBe(0);
      if (remove)
        await prisma.membership.create({ data: { userId: actor, circleId } });
    }
  } finally {
    generate = success;
  }
});

test("recovery requeues missed dispatches, reclaims expired leases, and stops after three claims", async () => {
  const request = await send();
  await prisma.zedReply.update({
    where: { messageId: request.id },
    data: { status: "RUNNING", attempts: 1, nextAttemptAt: new Date(0) },
  });
  const before = enqueued.length;
  await dispatchZedReplies(request.id);
  expect(
    enqueued.slice(before).some((job) => job.name === "reply-as-zed"),
  ).toBe(true);
  await replyAsZed(request.id);
  expect(
    (
      await prisma.zedReply.findUniqueOrThrow({
        where: { messageId: request.id },
      })
    ).status,
  ).toBe("SUCCEEDED");
  const exhausted = await send();
  await prisma.zedReply.update({
    where: { messageId: exhausted.id },
    data: { status: "RUNNING", attempts: 3, nextAttemptAt: new Date(0) },
  });
  await replyAsZed(exhausted.id);
  expect(
    (
      await prisma.zedReply.findUniqueOrThrow({
        where: { messageId: exhausted.id },
      })
    ).status,
  ).toBe("FAILED");
});

test("unavailable AI does not lose the message or leave it thinking forever", async () => {
  delete process.env.OPENROUTER_API_KEY;
  try {
    const request = await send();
    expect(request.zedReply).toEqual({
      status: "FAILED",
      errorCode: "UNAVAILABLE",
    });
  } finally {
    process.env.OPENROUTER_API_KEY = "test-only";
  }
});

test("an obsolete worker cannot publish after another attempt owns the lease", async () => {
  const success = generate;
  const request = await send();
  try {
    generate = async () => {
      await prisma.zedReply.update({
        where: { messageId: request.id },
        data: {
          attempts: { increment: 1 },
          nextAttemptAt: new Date(Date.now() + 180_000),
        },
      });
      return { reply: "Obsolete response" };
    };
    await replyAsZed(request.id);
    expect(
      await prisma.directMessage.count({ where: { replyToId: request.id } }),
    ).toBe(0);
    expect(
      (
        await prisma.zedReply.findUniqueOrThrow({
          where: { messageId: request.id },
        })
      ).status,
    ).toBe("RUNNING");
    generate = success;
    await prisma.zedReply.update({
      where: { messageId: request.id },
      data: { nextAttemptAt: new Date(0) },
    });
    await replyAsZed(request.id);
    expect(
      await prisma.directMessage.count({ where: { replyToId: request.id } }),
    ).toBe(1);
  } finally {
    generate = success;
  }
});

test("AI replies cannot forge profile mentions and follow the app's copy convention", async () => {
  const success = generate;
  try {
    generate = async () => ({
      reply: `Start here — ${mentionToken({ id: peer, name: "Peer", circleId })} can join you.`,
    });
    const request = await send();
    await replyAsZed(request.id);
    const reply = await prisma.directMessage.findFirstOrThrow({
      where: { replyToId: request.id, senderId: zedUserId },
    });
    expect(reply.body).toBe("Start here, @Peer can join you.");
  } finally {
    generate = success;
  }
});

test("history tools find old context, keep timing and quotes, and cannot cross scope", async () => {
  const { createZedHistoryTools } = await import("@/lib/zed-history");
  const { loadZedContext } = await import("@/lib/zed-replies");
  const historyCircle = await prisma.circle.create({
    data: {
      name: "History fixtures",
      slug: randomUUID(),
      timeZone: "America/Phoenix",
      memberships: { create: { userId: actor } },
    },
  });
  const conversation = await prisma.directConversation.create({
    data: { circleId: historyCircle.id, sequence: 104 },
  });
  const requestedAt = new Date("2026-11-04T02:36:00Z");
  const rows = Array.from({ length: 104 }, (_, index) => ({
    id: `zed-history-${index + 1}`,
    conversationId: conversation.id,
    clientId: randomUUID(),
    senderId: actor,
    sequence: index + 1,
    revision: index + 1,
    body:
      index === 0
        ? "Meet at the observatory Saturday at 8 PM."
        : `Ordinary conversation ${index + 1}`,
    createdAt: new Date(requestedAt.getTime() - (101 - index) * 3600_000),
  }));
  rows[99].body = "@Zed when did we agree to meet at the observatory?";
  rows[99].createdAt = requestedAt;
  rows[100].body = "FUTURE HISTORY SECRET";
  await prisma.directMessage.createMany({ data: rows });
  await prisma.directMessage.update({
    where: { id: rows[2].id },
    data: { body: "DELETED HISTORY SECRET", deletedAt: new Date() },
  });
  await prisma.directMessage.update({
    where: { id: rows[98].id },
    data: { replyToId: rows[0].id },
  });
  await prisma.directMessage.update({
    where: { id: rows[97].id },
    data: { replyToId: rows[2].id },
  });
  await prisma.directMessage.update({
    where: { id: rows[96].id },
    data: { replyToId: rows[100].id },
  });
  const privateRow = await prisma.directMessage.findFirstOrThrow({
    where: { conversationId: dm },
  });
  await prisma.directMessage.update({
    where: { id: rows[95].id },
    data: { replyToId: privateRow.id },
  });
  await prisma.directReaction.create({
    data: { messageId: rows[98].id, userId: actor, emoji: "👍" },
  });
  const scope = {
    conversationId: conversation.id,
    circleId: historyCircle.id,
    userId: actor,
    sequence: 100,
  };
  const clock = {
    requestId: rows[99].id,
    requestedAt,
    now: requestedAt,
    timeZone: "America/Phoenix",
  };
  const { context } = await loadZedContext({
    ...scope,
    id: clock.requestId,
    createdAt: requestedAt,
  });
  expect(context).toContain("Meet at the observatory Saturday at 8 PM."); // Quoted outside the window.
  expect(context).toContain('"emoji":"👍"');
  expect(context).toContain("Nov 3, 2026");
  expect(context).toContain('"hasMore":true');
  for (const secret of [
    "DELETED HISTORY SECRET",
    "FUTURE HISTORY SECRET",
    "PRIVATE DM SECRET",
  ])
    expect(context).not.toContain(secret);
  const tools = createZedHistoryTools(scope, clock);
  const options = { toolCallId: "test", messages: [], context: {} };
  const bySpeaker = await tools.search_chat_history.execute?.(
    { query: actor },
    options,
  );
  if (!bySpeaker || !("messages" in bySpeaker))
    throw new Error("Expected speaker search results");
  expect(bySpeaker.messages).toHaveLength(20);
  expect(bySpeaker.hasMore).toBe(true);
  const search = await tools.search_chat_history.execute?.(
    { query: "OBSERVATORY" },
    options,
  );
  if (!search || !("messages" in search))
    throw new Error("Expected history results");
  expect(search.messages.map((row) => row.id)).toContain(rows[0].id);
  expect(
    search.messages.every((row) => row.gapSincePreviousMessage === null),
  ).toBe(true);
  const around = await tools.read_chat_history.execute?.(
    { aroundMessageId: rows[0].id },
    options,
  );
  if (!around || !("messages" in around))
    throw new Error("Expected context around match");
  expect(around.messages[0].text).toContain("observatory");
  expect(around.messages[1].gapSincePreviousMessage).toBe("1 hour");
  const latest = await tools.read_chat_history.execute?.({}, options);
  if (!latest || !("messages" in latest))
    throw new Error("Expected recent page");
  expect(latest.hasMore).toBe(true);
  const earlier = await tools.read_chat_history.execute?.(
    { beforeMessageId: latest.oldestMessageId ?? undefined },
    options,
  );
  if (!earlier || !("messages" in earlier))
    throw new Error("Expected earlier page");
  expect(earlier.messages.at(-1)?.sequence).toBeLessThan(
    latest.messages[0].sequence,
  );
  for (const id of [privateRow.id, rows[100].id, rows[2].id]) {
    expect(
      await tools.read_chat_history.execute?.({ aroundMessageId: id }, options),
    ).toHaveProperty("error");
  }
  const denied = createZedHistoryTools({ ...scope, userId: outsider }, clock);
  const privateSearch = await denied.search_chat_history.execute?.(
    { query: "observatory" },
    options,
  );
  expect(privateSearch).toHaveProperty("messages", []);
  await prisma.membership.delete({
    where: { userId_circleId: { userId: actor, circleId: historyCircle.id } },
  });
  const revoked = createZedHistoryTools(scope, clock);
  expect(await revoked.read_chat_history.execute?.({}, options)).toHaveProperty(
    "messages",
    [],
  );
  await prisma.circle.delete({ where: { id: historyCircle.id } });
});
