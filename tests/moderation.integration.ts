import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use a disposable Postgres fixture.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const db = getPrisma();
const prefix = "safety-" + randomUUID();
const circle = prefix + "-circle",
  other = prefix + "-other",
  owner = prefix + "-owner",
  writer = prefix + "-writer",
  reader = prefix + "-reader",
  outsider = prefix + "-outsider";
mock.module("@/lib/request", () => ({
  hasSameOrigin: (r: Request) => r.headers.get("origin") === "http://localhost",
  getRequestMembership: async (headers: Headers) => {
    const userId = headers.get("x-test-user") || "";
    const m = await db.membership.findFirst({ where: { userId } });
    return m ? { session: { user: { id: userId } }, membership: m } : null;
  },
}));
const { POST, GET } = await import("@/app/api/moderation/route");
const { GET: inbox } = await import("@/app/api/notifications/route");
const { POST: reply } = await import("@/app/api/replies/route");
const { getFeedPage } = await import("@/lib/social-data");
const { isBlockedPair, notificationContentHidden, notificationVisibility } =
  await import("@/lib/moderation");
const { allowedCommunityText } = await import("@/lib/community-text");
let first = "",
  second = "";
async function post(user: string, body: object, origin = "http://localhost") {
  return POST(
    new Request("http://localhost/api/moderation", {
      method: "POST",
      headers: {
        "x-test-user": user,
        origin,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );
}
async function state(user: string) {
  const response = await GET(
    new Request("http://localhost/api/moderation", {
      headers: { "x-test-user": user },
    }),
  );
  return response.json();
}
async function feed(user: string) {
  return (await getFeedPage({ viewerId: user, circleId: circle })).items.map(
    (r) => r.id,
  );
}
beforeAll(async () => {
  await db.user.createMany({
    data: [owner, writer, reader, outsider].map((id) => ({
      id,
      email: id + "@example.invalid",
      name: id,
    })),
  });
  await db.circle.createMany({
    data: [circle, other].map((id) => ({ id, name: id, slug: id })),
  });
  await db.membership.createMany({
    data: [
      { userId: owner, circleId: circle, role: "OWNER" },
      { userId: writer, circleId: circle },
      { userId: reader, circleId: circle },
      { userId: outsider, circleId: other, role: "OWNER" },
    ],
  });
  const day = new Date("2026-11-17T00:00:00Z");
  const entry = await db.checkIn.create({
    data: { circleId: circle, userId: writer, day, signal: "YAY" },
  });
  for (let i = 0; i < 2; i++) {
    const u = await db.checkInUpdate.create({
      data: {
        circleId: circle,
        userId: writer,
        day,
        signal: "YAY",
        checkInId: entry.id,
        journal: "Training log " + i,
      },
    });
    if (!i) first = u.id;
    else second = u.id;
  }
});
afterAll(async () => {
  await db.circle.deleteMany({ where: { id: { in: [circle, other] } } });
  await db.user.deleteMany({
    where: { id: { in: [owner, writer, reader, outsider] } },
  });
  await db.$disconnect();
});
test("reports isolate circles, conceal actual content, allow owner decisions and preserve other posts", async () => {
  const input = {
    action: "report",
    kind: "check-in",
    id: first,
    reason: "Privacy violation",
  };
  expect((await post(outsider, input)).status).toBe(404);
  expect((await post(writer, input)).status).toBe(404);
  expect((await post(reader, input, "http://elsewhere")).status).toBe(403);
  expect((await post(reader, input)).status).toBe(200);
  expect((await post(reader, input)).status).toBe(200);
  const mine = await state(reader),
    queue = (await state(owner)).queue;
  expect(mine.queue).toEqual([]);
  expect(queue).toHaveLength(1);
  expect(queue[0].text).toBe("Training log 0");
  const notice = { recipientId: reader, circleId: circle, entityId: first };
  expect(await notificationContentHidden(notice, db)).toBe(true);
  expect(
    await notificationContentHidden({ ...notice, recipientId: owner }, db),
  ).toBe(false);
  expect(
    (await notificationVisibility(reader, circle)).includes({
      data: { replyId: first },
    }),
  ).toBe(false);
  expect(
    (await notificationVisibility(reader, circle)).includes({
      entityId: second,
    }),
  ).toBe(true);
  expect(await feed(reader)).toEqual([second]);
  expect(await feed(owner)).toContain(first);
  const decision = { action: "resolve", decision: "HIDDEN", id: queue[0].id };
  expect((await post(reader, decision)).status).toBe(403);
  expect((await post(outsider, decision)).status).toBe(404);
  expect((await post(owner, decision)).status).toBe(200);
  expect(await feed(owner)).toEqual([second]);
  expect((await state(owner)).queue).toEqual([]);
  expect(await db.checkInUpdate.count({ where: { id: first } })).toBe(1);
});
test("blocking prevents interaction in both directions and can be undone", async () => {
  expect(
    (await post(reader, { action: "block", kind: "check-in", id: second }))
      .status,
  ).toBe(200);
  expect(await isBlockedPair(writer, reader)).toBe(true);
  const reminder = {
    recipientId: reader,
    actorId: reader,
    circleId: circle,
    kind: "STREAK_REMINDER" as const,
    title: "Reminder",
    body: "Time to check in",
  };
  await db.notification.createMany({
    data: [
      ...Array.from({ length: 75 }, () => reminder),
      { ...reminder, readAt: new Date() },
      { ...reminder, createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
      { ...reminder, actorId: writer },
      { ...reminder, entityId: first },
      { ...reminder, data: { replyId: first } },
    ],
  });
  for (const unreadOnly of [false, true]) {
    const response = await inbox(
      new Request(
        "http://localhost/api/notifications" + (unreadOnly ? "?unread=1" : ""),
        {
          headers: { "x-test-user": reader, origin: "http://localhost" },
        },
      ),
    );
    const result = await response.json();
    expect(response.status).toBe(200);
    expect(result.unreadCount).toBe(75);
    expect(result.notifications).toHaveLength(unreadOnly ? 75 : 76);
  }

  expect(await feed(reader)).toEqual([]);
  expect(
    (await state(reader)).blocked.map((b: { id: string }) => b.id),
  ).toEqual([writer]);
  const response = await reply(
    new Request("http://localhost/api/replies", {
      method: "POST",
      headers: {
        "x-test-user": reader,
        origin: "http://localhost",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        targetType: "CHECK_IN_UPDATE",
        targetId: second,
        body: "test",
      }),
    }),
  );
  expect(response.status).toBe(404);
  expect((await post(reader, { action: "unblock", id: writer })).status).toBe(
    200,
  );
  expect(await isBlockedPair(writer, reader)).toBe(false);
  expect(await feed(reader)).toContain(second);
});
test("text screening rejects explicit harassment and accepts ordinary circle conversation", () => {
  expect(allowedCommunityText("GO KiLL yourself")).toBe(false);
  expect(allowedCommunityText("I’ll kill you")).toBe(false);
  expect(allowedCommunityText("I will finish this workout tomorrow")).toBe(
    true,
  );
});
