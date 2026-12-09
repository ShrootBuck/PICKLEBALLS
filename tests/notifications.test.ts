import { beforeEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
let storedPrefs: Record<string, boolean> | null = null;
let replyRow: Record<string, unknown> | null = null;
const replyFind = mock(async () => replyRow);
const participantsFind = mock(async () => [
  { authorId: "participant" },
  { authorId: "owner" },
  { authorId: "actor" },
  { authorId: "departed" },
]);
const membersFind = mock(async () => [
  { userId: "owner" },
  { userId: "participant" },
  { userId: "reviewer" },
  { userId: "actor" },
]);
const create = mock(async () => ({ id: "notification-1" }));
const upsert = mock(async () => ({ id: "notification-1" }));
const findMany = mock(async () => []);
const count = mock(async () => 0);
const updateMany = mock(async () => ({ count: 2 }));
let workerConfigured = false;
const enqueuePush = mock(async () => ({ id: "job-push" }));
const existingNotification = mock(
  async (): Promise<Record<string, unknown> | null> => ({
    id: "notification-1",
  }),
);
const membershipFind = mock(
  async (): Promise<{ userId: string } | null> => ({ userId: "recipient" }),
);
mock.module("@/lib/queue", () => ({
  usesLocalWorker: () => workerConfigured,
  enqueueJob: enqueuePush,
}));
const sendPush = mock(async () => {});
mock.module("@/lib/prisma", () => ({
  getPrisma: () => ({
    contentReport: { findMany: async () => [], findFirst: async () => null },
    userBlock: { findMany: async () => [], findFirst: async () => null },
    socialReply: { findFirst: replyFind, findMany: participantsFind },
    taskProofReview: {
      findMany: async () => [
        { reviewerId: "reviewer" },
        { reviewerId: "actor" },
        { reviewerId: "departed" },
      ],
    },
    membership: { findMany: membersFind, findUnique: membershipFind },
    notificationPreference: {
      findUnique: async () => storedPrefs,
      findMany: async () => [],
    },
    notification: {
      create,
      upsert,
      findMany,
      count,
      updateMany,
      findUnique: existingNotification,
    },
  }),
}));
mock.module("@/lib/push", () => ({ sendPushToUser: sendPush }));
mock.module("@/lib/request", () => ({
  hasSameOrigin: () => true,
  getRequestMembership: async () => ({
    session: { user: { id: "recipient" } },
    membership: { circleId: "circle" },
  }),
}));
const {
  createNotificationAndPush,
  deliverQueuedNotification,
  notifyReplyReceived,
} = await import("@/lib/notifications");
const runNotification = ({ notificationId }: { notificationId: string }) =>
  deliverQueuedNotification(notificationId);
const { GET } = await import("@/app/api/notifications/route");
const { POST } = await import("@/app/api/notifications/mark-all-read/route");
const { inboxKinds, notificationInboxWindowMs } = await import(
  "@/lib/notification-policy"
);
const input = {
  recipientId: "recipient",
  actorId: "actor",
  circleId: "circle",
  title: "Update",
  body: "Details",
};

beforeEach(() => {
  workerConfigured = false;
  storedPrefs = null;
  replyRow = null;
  for (const fn of [
    membershipFind,
    replyFind,
    participantsFind,
    membersFind,
    create,
    upsert,
    findMany,
    count,
    updateMany,
    sendPush,
    enqueuePush,
    existingNotification,
  ])
    fn.mockClear();
});

test("retired task and check-in notices never create rows or pushes, even with old opt-ins", async () => {
  storedPrefs = {
    taskMissed: true,
    taskCreated: true,
    checkIns: true,
    screenTime: true,
    proofsSubmitted: true,
  };
  for (const kind of [
    "TASK_MISSED",
    "TASK_CREATED",
    "TASK_RENEGOTIATED",
    "CHECK_IN_SET",
  ] as const) {
    expect(await createNotificationAndPush({ ...input, kind })).toBeNull();
  }
  expect(create).not.toHaveBeenCalled();
  expect(sendPush).not.toHaveBeenCalled();
});

test("muting photo push keeps the photo in the inbox", async () => {
  storedPrefs = { proofsSubmitted: false, screenTime: true };
  expect(
    await createNotificationAndPush({ ...input, kind: "PROOF_SUBMITTED" }),
  ).toEqual({ id: "notification-1" });
  expect(create).toHaveBeenCalledTimes(1);
  expect(sendPush).not.toHaveBeenCalled();
});

test("direct replies and verdicts always reach inbox and push", async () => {
  storedPrefs = {
    replies: false,
    proofReviews: false,
    proofsSubmitted: false,
    screenTime: false,
  };
  for (const kind of [
    "REPLY_POSTED",
    "PROOF_APPROVED",
    "PROOF_CHALLENGED",
  ] as const) {
    await createNotificationAndPush({ ...input, kind });
  }
  expect(create).toHaveBeenCalledTimes(3);
  expect(sendPush).toHaveBeenCalledTimes(3);
});

test("retired weekly reminders never create inbox rows or push", async () => {
  storedPrefs = { proofsSubmitted: true, screenTime: true };
  expect(
    await createNotificationAndPush({
      ...input,
      kind: "SCREEN_TIME_REMINDER",
      actorId: "recipient",
      allowSelf: true,
    }),
  ).toBeNull();
  expect(create).not.toHaveBeenCalled();
  expect(sendPush).not.toHaveBeenCalled();
});

test("self activity does not notify without explicit permission", async () => {
  expect(
    await createNotificationAndPush({
      ...input,
      actorId: "recipient",
      kind: "REPLY_POSTED",
    }),
  ).toBeNull();
  expect(create).not.toHaveBeenCalled();
});

test("inbox, unread count, and mark-all-read share the recipient, circle and kind filter, limited to the last 24 hours", async () => {
  const before = Date.now();
  const response = await GET(
    new Request("http://localhost/api/notifications?unread=1"),
  );
  expect(response.status).toBe(200);
  const recent = {
    gte: expect.any(Date) as Date,
  };
  const where = {
    actorId: { notIn: [] },
    recipientId: "recipient",
    circleId: "circle",
    kind: { in: inboxKinds },
    createdAt: recent,
    readAt: null,
  };
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
  expect((await response.json()).unreadCount).toBe(0);
  const [call] = findMany.mock.calls as unknown as [
    [{ where: { createdAt: { gte: Date } } }],
  ];
  const since = call[0].where.createdAt.gte;
  expect(since.getTime()).toBeGreaterThanOrEqual(
    before - notificationInboxWindowMs,
  );
  expect(since.getTime()).toBeLessThanOrEqual(
    Date.now() - notificationInboxWindowMs,
  );
  await POST(
    new Request("http://localhost/api/notifications/mark-all-read", {
      method: "POST",
    }),
  );
  expect(updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        recipientId: "recipient",
        circleId: "circle",
        kind: { in: inboxKinds },
        readAt: null,
      },
    }),
  );
});

test("with a worker, notifications queue the push without sending inside the web request", async () => {
  workerConfigured = true;
  await createNotificationAndPush({ ...input, kind: "REPLY_POSTED" });
  expect(sendPush).not.toHaveBeenCalled();
  expect(enqueuePush).toHaveBeenCalledWith(
    "notification",
    { notificationId: "notification-1" },
    "push:notification-1",
  );
});

test("retry after enqueue failure reuses the inbox row and the same push key", async () => {
  workerConfigured = true;
  enqueuePush.mockRejectedValueOnce(new Error("Unavailable"));
  const notification = {
    ...input,
    kind: "REPLY_POSTED" as const,
    dedupeKey: "reply:1:user",
  };
  await expect(createNotificationAndPush(notification)).rejects.toThrow(
    "Unavailable",
  );
  await expect(createNotificationAndPush(notification)).resolves.toEqual({
    id: "notification-1",
  });
  expect(upsert).toHaveBeenCalledTimes(2);
  expect(upsert.mock.calls[0]).toEqual(upsert.mock.calls[1]);
  expect(enqueuePush).toHaveBeenCalledTimes(2);
  expect(enqueuePush.mock.calls[0]).toEqual(enqueuePush.mock.calls[1]);
});

const post = (kind: string, extra: object = {}) => ({
  id: "target",
  kind,
  authorId: "owner",
  circleId: "circle",
  author: { name: "Owner" },
  proof: null,
  streakEvent: null,
  ...extra,
});
for (const [name, relation, field, target, url] of [
  [
    "task",
    "commitment",
    "commitmentId",
    { id: "target", userId: "owner", title: "Task" },
    "/squad?circle=circle&focus=target",
  ],
  [
    "proof",
    "post",
    "postId",
    post("PROOF", { proof: { commitment: { id: "task", title: "Task" } } }),
    "/posts/proof/target?circle=circle",
  ],
  [
    "check-in",
    "post",
    "postId",
    post("CHECK_IN"),
    "/posts/check-in/target?circle=circle",
  ],
  [
    "screen time",
    "post",
    "postId",
    post("SCREEN_TIME"),
    "/posts/screen-time/target?circle=circle",
  ],
  [
    "bucket item",
    "bucketItem",
    "bucketItemId",
    { id: "target", proposerId: "owner", title: "Go skydiving" },
    "/bucket-list/target?circle=circle",
  ],
] as const) {
  test(`${name} replies notify owners and participants once, excluding self and former members`, async () => {
    const createdAt = new Date("2026-09-12T12:00:00Z");
    replyRow = {
      id: "reply",
      authorId: "actor",
      author: { name: "Alex" },
      body: "",
      createdAt,
      reviewDecision: null,
      [relation]: target,
    };
    await notifyReplyReceived({
      replyId: "reply",
      authorId: "actor",
      circleId: "circle",
    });
    expect(participantsFind).toHaveBeenCalledWith({
      where: {
        circleId: "circle",
        [field]: "target",
        createdAt: { lte: createdAt },
        authorId: { not: "actor" },
      },
      distinct: ["authorId"],
      select: { authorId: true },
    });
    expect(upsert).toHaveBeenCalledTimes(2);
    for (const recipientId of ["owner", "participant"])
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            recipientId,
            dedupeKey: `reply:reply:${recipientId}`,
            body: "Sent an attachment",
          }),
        }),
      );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          recipientId: "participant",
          title: "Alex replied to a thread you’re participating in",
          data: expect.objectContaining({ url: `${url}#reply-reply` }),
        }),
      }),
    );
  });
}

test("verdicts reach the post author as approvals or challenges", async () => {
  replyRow = {
    id: "reply",
    authorId: "actor",
    author: { name: "Alex" },
    body: "Needs the last page.",
    createdAt: new Date("2026-09-12T12:00:00Z"),
    reviewDecision: "CHALLENGED",
    post: post("CHECK_IN"),
  };
  await notifyReplyReceived({
    replyId: "reply",
    authorId: "actor",
    circleId: "circle",
  });
  expect(upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      create: expect.objectContaining({
        recipientId: "owner",
        kind: "PROOF_CHALLENGED",
        title: "Alex challenged your check-in",
      }),
    }),
  );
  expect(upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      create: expect.objectContaining({
        recipientId: "participant",
        kind: "REPLY_POSTED",
      }),
    }),
  );
});

test("deleted replies and mismatched authors produce no notifications", async () => {
  const payload = { replyId: "reply", authorId: "actor", circleId: "circle" };
  expect(await notifyReplyReceived(payload)).toEqual([]);
  replyRow = { authorId: "someone-else" };
  expect(await notifyReplyReceived(payload)).toEqual([]);
  expect(participantsFind).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

const queuedNotification = {
  id: "notification-1",
  recipientId: "recipient",
  circleId: "circle",
  kind: "REPLY_POSTED",
  title: "Reply",
  body: "Hello",
  readAt: null,
  data: { url: "/posts/proof/proof?circle=circle" },
};

test("queued pushes skip deleted or already-read notifications", async () => {
  for (const row of [null, { ...queuedNotification, readAt: new Date() }]) {
    existingNotification.mockResolvedValueOnce(row);
    expect(await runNotification({ notificationId: "notification-1" })).toEqual(
      { skipped: true },
    );
  }
  expect(sendPush).not.toHaveBeenCalled();
});

test("queued pushes skip recipients who left the circle", async () => {
  existingNotification.mockResolvedValueOnce(queuedNotification);
  membershipFind.mockResolvedValueOnce(null);
  expect(await runNotification({ notificationId: "notification-1" })).toEqual({
    skipped: true,
  });
  expect(sendPush).not.toHaveBeenCalled();
});

test("unread queued pushes still reach current members", async () => {
  existingNotification.mockResolvedValueOnce(queuedNotification);
  await runNotification({ notificationId: "notification-1" });
  expect(membershipFind).toHaveBeenCalledWith({
    where: { userId_circleId: { userId: "recipient", circleId: "circle" } },
    select: { userId: true },
  });
  expect(sendPush).toHaveBeenCalledWith(
    "recipient",
    expect.objectContaining({
      title: "Reply",
      url: "/posts/proof/proof?circle=circle",
      notificationId: "notification-1",
    }),
    true,
  );
});
