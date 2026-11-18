import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Run bun run test:integration against disposable Postgres.");
mock.module("server-only", () => ({}));
const push = mock(
  async (_userId: string, _payload: unknown, _retry?: boolean) => ({
    sent: 1,
    removed: 0,
  }),
);
mock.module("@/lib/push", () => ({ sendPushToUser: push }));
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
const { adminBannerRoute, bannerSnapshot } = await import("@/lib/banners");
const { deliverBannerPush, recoverBannerPushes } = await import(
  "@/lib/banner-push"
);
const { getRealtimeHub } = await import("@/lib/realtime-server");
const { localDateTimeValue } = await import("@/lib/time");
const db = getPrisma();
const admin = `banner-admin-${randomUUID()}`;
const user = `banner-user-${randomUUID()}`;
const origin = "http://localhost:3317";
const draft = () => ({
  message: "An arbitrary announcement",
  color: "#3344ff",
  dismissible: true,
  startsAt: localDateTimeValue(
    new Date(Date.now() - 60_000),
    "America/Phoenix",
  ),
  endsAt: localDateTimeValue(
    new Date(Date.now() + 3600_000),
    "America/Phoenix",
  ),
});
function request(
  method: string,
  data?: unknown,
  actor: string | null = admin,
  source = origin,
) {
  return new Request(`${origin}/api/superadmin/banners`, {
    method,
    headers: { origin: source, ...(actor ? { "x-test-user": actor } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
}
beforeAll(async () => {
  await db.user.createMany({
    data: [
      {
        id: admin,
        name: "Admin",
        email: `${admin}@example.invalid`,
        discordId: "1104218586039455774",
      },
      { id: user, name: "User", email: `${user}@example.invalid` },
    ],
  });
});
afterAll(async () => {
  await db.banner.deleteMany();
  await db.user.deleteMany({ where: { id: { in: [admin, user] } } });
  await getRealtimeHub().close();
  await db.$disconnect();
});

test("only the super admin can manage banners; mutations require the same origin", async () => {
  expect((await adminBannerRoute(request("GET", undefined, null))).status).toBe(
    401,
  );
  expect((await adminBannerRoute(request("GET", undefined, user))).status).toBe(
    404,
  );
  for (const method of ["POST", "PATCH", "DELETE"]) {
    expect(
      (
        await adminBannerRoute(
          request(method, draft(), user),
          method === "POST" ? undefined : Promise.resolve({ id: "missing" }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await adminBannerRoute(
          request(method, draft(), admin, "https://other.example"),
          method === "POST" ? undefined : Promise.resolve({ id: "missing" }),
        )
      ).status,
    ).toBe(403);
  }
  expect(await db.banner.count()).toBe(0);
});

test("create, edit, and delete preserve exact Phoenix windows and public fields", async () => {
  const input = draft();
  const created = await adminBannerRoute(request("POST", input));
  expect(created.status).toBe(201);
  expect(created.headers.get("cache-control")).toBe("no-store");
  const first = (await created.json()).banners[0];
  expect(first.dismissible).toBe(true);
  expect(localDateTimeValue(new Date(first.startsAt), "America/Phoenix")).toBe(
    input.startsAt,
  );
  const updated = await adminBannerRoute(
    request("PATCH", { ...input, message: "Updated text", dismissible: false }),
    Promise.resolve({ id: first.id }),
  );
  expect(updated.status).toBe(200);
  const second = (await updated.json()).banners[0];
  expect(second.message).toBe("Updated text");
  expect(second.dismissible).toBe(false);
  expect(second.updatedAt).not.toBe(first.updatedAt);
  const publiclyVisible = await bannerSnapshot();
  expect(publiclyVisible.banners[0]).toEqual(second);
  expect(Object.keys(second).sort()).toEqual(
    [
      "id",
      "message",
      "color",
      "dismissible",
      "startsAt",
      "endsAt",
      "updatedAt",
    ].sort(),
  );
  expect(
    (
      await adminBannerRoute(
        request("DELETE"),
        Promise.resolve({ id: first.id }),
      )
    ).status,
  ).toBe(200);
  expect((await bannerSnapshot()).banners).toHaveLength(0);
  expect(
    (
      await adminBannerRoute(
        request("PATCH", input),
        Promise.resolve({ id: first.id }),
      )
    ).status,
  ).toBe(404);
});

test("public snapshots retain every overlapping and upcoming banner but exclude ended ones", async () => {
  const now = Date.now();
  for (const [id, start, end] of [
    ["ended", -2000, -1000],
    ["active-a", -1000, 1000],
    ["active-b", -500, 1500],
    ["future", 2000, 3000],
  ] as const) {
    await db.banner.create({
      data: {
        id,
        message: id,
        color: "#000000",
        startsAt: new Date(now + start),
        endsAt: new Date(now + end),
      },
    });
  }
  expect((await bannerSnapshot()).banners.map((banner) => banner.id)).toEqual([
    "active-a",
    "active-b",
    "future",
  ]);
  expect((await bannerSnapshot(true)).banners).toHaveLength(4);
  await db.banner.deleteMany();
});

test("invalid windows and unsafe colors cannot be saved", async () => {
  const input = draft();
  for (const patch of [
    { endsAt: input.startsAt },
    { startsAt: "nope" },
    { color: "red;background:url(example)" },
    { dismissible: "true" },
    { message: " " },
    { startsAt: "2020-01-01T20:00", endsAt: "2020-01-01T21:00" },
  ])
    expect(
      (await adminBannerRoute(request("POST", { ...input, ...patch }))).status,
    ).toBe(400);
  expect(await db.banner.count()).toBe(0);
});

test("committed banner changes reach all connected users and rollbacks stay silent", async () => {
  const events = [[], []] as Array<Array<{ type: string }>>;
  const hub = getRealtimeHub();
  const subscriptions = [admin, user].map((id, i) =>
    hub.subscribe(id, (event) => events[i].push(event)),
  );
  const writer = new Client({ connectionString: process.env.DATABASE_URL });
  const until = async (condition: () => boolean) => {
    for (let i = 0; !condition() && i < 100; i++) await Bun.sleep(20);
    expect(condition()).toBe(true);
  };
  try {
    await writer.connect();
    await until(() =>
      events.every((list) => list.some((event) => event.type === "ready")),
    );
    await adminBannerRoute(request("POST", draft()));
    await until(() =>
      events.every((list) => list.some((event) => event.type === "banners")),
    );
    for (const list of events) list.length = 0;
    await writer.query("BEGIN");
    await writer.query('UPDATE "Banner" SET message = $1', ["Rolled back"]);
    await writer.query("ROLLBACK");
    await Bun.sleep(150);
    expect(
      events.flat().filter((event) => event.type === "banners"),
    ).toHaveLength(0);
    await db.banner.deleteMany();
    await until(() =>
      events.every((list) => list.some((event) => event.type === "banners")),
    );
  } finally {
    for (const unsubscribe of subscriptions) unsubscribe();
    await writer.end();
  }
});

test("new banners notify every enrolled user once, including the creator and users with all categories off", async () => {
  await db.banner.deleteMany();
  await db.pushSubscription.createMany({
    data: [user, user].map((userId, index) => ({
      userId,
      endpoint: `https://fcm.googleapis.com/fcm/send/banner-${index}`,
      p256dh: "test",
      auth: "test",
    })),
  });
  const nativeSession = await db.session.create({
    data: {
      id: randomUUID(),
      token: randomUUID(),
      userId: admin,
      expiresAt: new Date(Date.now() + 86400_000),
      nativePushDevices: {
        create: {
          installationHash: randomUUID(),
          token: `ExpoPushToken[${randomUUID()}]`,
        },
      },
    },
  });
  await db.notificationPreference.create({
    data: {
      userId: user,
      directMessages: false,
      groupMessages: false,
      supportReplies: false,
      proofsSubmitted: false,
      streakReminders: false,
      streakWarnings: false,
    },
  });
  for (const dismissible of [true, false]) {
    push.mockClear();
    const input = {
      ...draft(),
      dismissible,
      // Scheduled announcements wait until they become visible.
      startsAt: localDateTimeValue(
        new Date(Date.now() + 60_000),
        "America/Phoenix",
      ),
    };
    const response = await adminBannerRoute(request("POST", input));
    expect(response.status).toBe(201);
    const banner = await db.banner.findFirstOrThrow();
    const deliveries = await db.bannerPushDelivery.findMany({
      where: { bannerId: banner.id },
    });
    expect(deliveries.map((row) => row.recipientId).sort()).toEqual(
      [admin, user].sort(),
    );
    expect(push).not.toHaveBeenCalled();
    await recoverBannerPushes();
    await deliverBannerPush(deliveries[0].id);
    expect(push).not.toHaveBeenCalled();
    expect(
      await db.bannerPushDelivery.count({
        where: { bannerId: banner.id, completedAt: null },
      }),
    ).toBe(2);
    // Simulate activation of a banner created more than a day ago.
    await db.bannerPushDelivery.updateMany({
      where: { bannerId: banner.id },
      data: { createdAt: new Date(Date.now() - 3 * 86400_000) },
    });
    await db.banner.update({
      where: { id: banner.id },
      data: { startsAt: new Date(Date.now() - 1000) },
    });
    await recoverBannerPushes();
    expect(push).toHaveBeenCalledTimes(2);
    for (const recipient of [admin, user])
      expect(push).toHaveBeenCalledWith(
        recipient,
        {
          title: "New announcement",
          body: input.message,
          url: "/",
          tag: `banner:${banner.id}`,
        },
        true,
      );
    await recoverBannerPushes();
    await adminBannerRoute(
      request("PATCH", { ...input, message: "Edited announcement" }),
      Promise.resolve({ id: banner.id }),
    );
    expect(push).toHaveBeenCalledTimes(2);
    await adminBannerRoute(
      request("DELETE"),
      Promise.resolve({ id: banner.id }),
    );
    expect(push).toHaveBeenCalledTimes(2);
  }
  await db.session.delete({ where: { id: nativeSession.id } });
  push.mockClear();
  await adminBannerRoute(request("POST", draft()));
  expect(push.mock.calls.map(([id]) => id)).toEqual([user]);
});

test("failed pushes remain recoverable; concurrent delivery attempts do not double send", async () => {
  await db.banner.deleteMany();
  push.mockClear();
  push.mockRejectedValueOnce(new Error("Temporary provider outage"));
  const created = await adminBannerRoute(request("POST", draft()));
  expect(created.status).toBe(201);
  const delivery = await db.bannerPushDelivery.findFirstOrThrow();
  expect(delivery.completedAt).toBeNull();
  expect(delivery.attempts).toBe(1);
  await db.bannerPushDelivery.update({
    where: { id: delivery.id },
    data: { nextAttemptAt: new Date(0) },
  });
  push.mockClear();
  await Promise.all([
    deliverBannerPush(delivery.id),
    deliverBannerPush(delivery.id),
  ]);
  expect(push).toHaveBeenCalledTimes(1);
  expect(
    (
      await db.bannerPushDelivery.findUniqueOrThrow({
        where: { id: delivery.id },
      })
    ).completedAt,
  ).not.toBeNull();
});

test("banner and delivery records roll back together if recipient persistence fails", async () => {
  await db.banner.deleteMany();
  push.mockClear();
  await db.$executeRaw`ALTER TABLE "BannerPushDelivery" ADD CONSTRAINT "test_delivery_failure" CHECK (false)`;
  try {
    expect((await adminBannerRoute(request("POST", draft()))).status).toBe(500);
    expect(await db.banner.count()).toBe(0);
    expect(await db.bannerPushDelivery.count()).toBe(0);
    expect(push).not.toHaveBeenCalled();
  } finally {
    await db.$executeRaw`ALTER TABLE "BannerPushDelivery" DROP CONSTRAINT "test_delivery_failure"`;
  }
});
