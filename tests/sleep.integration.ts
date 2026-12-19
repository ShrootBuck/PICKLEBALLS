import { afterAll, expect, mock, test } from "bun:test";
import sharp from "sharp";
import { getPrisma } from "@/lib/prisma";
import { dateKey, requireDateKey, shiftDateKey } from "@/lib/time";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL ?? "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use bun run test:integration with disposable Postgres.");
mock.module("server-only", () => ({}));
const db = getPrisma();
const originalFetch = globalThis.fetch;
const key = process.env.OPENROUTER_API_KEY;
const userId = "sleep-reader";
const circleId = "sleep-circle";
const peer = "sleep-peer";
const zone = "America/Phoenix";
const day = dateKey(zone);
mock.module("@/lib/request", () => ({
  getRequestMembership: async () => ({
    membership: { userId, circleId, circle: { timeZone: zone } },
  }),
  hasSameOrigin: () => true,
}));
const { POST, DELETE, GET } = await import("@/app/api/sleep/route");
const { sleepBoard } = await import("@/lib/sleep-server");
afterAll(async () => {
  globalThis.fetch = originalFetch;
  if (key === undefined) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = key;
  await db.$disconnect();
});

test("private sleep reads, replacement, stale requests, visibility and removal", async () => {
  await db.user.createMany({
    data: [userId, peer].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  await db.circle.create({
    data: { id: circleId, slug: circleId, name: "Sleep", timeZone: zone },
  });
  await db.membership.createMany({
    data: [userId, peer].map((id) => ({ circleId, userId: id })),
  });
  const png = await sharp({
    create: { width: 40, height: 40, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  const url = `http://localhost/api/sleep?circleId=${circleId}&day=${day}`;
  const submit = (path = url, consent = "yes") =>
    POST(
      new Request(path, {
        method: "POST",
        body: new Uint8Array(png),
        headers: { "content-type": "image/png", "x-sleep-consent": consent },
      }),
    );
  const apple = {
    source: "apple_health",
    metric: "time_asleep",
    period: "one_night",
    wakeDate: day,
    hours: 7,
    minutes: 5,
  };
  let result = apple;
  let sent = "";
  process.env.OPENROUTER_API_KEY = "test-only";
  globalThis.fetch = (async (_url, init) => {
    sent = String(init?.body);
    return Response.json({
      id: "test",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(result) },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
  }) as typeof fetch;
  expect((await submit(url, "")).status).toBe(400);
  expect((await submit(url.replace(circleId, "another-circle"))).status).toBe(
    409,
  );
  expect((await submit(url.replace(day, shiftDateKey(day, -1)))).status).toBe(
    409,
  );
  expect(sent).toBe("");
  expect(await (await submit()).json()).toEqual({ minutes: 425 });
  expect(sent).toContain("data:image/webp;base64,");
  expect(sent).toContain("Garmin Connect");
  expect(sent).toContain("Apple Health");
  result = {
    ...apple,
    source: "garmin_connect",
    metric: "sleep_duration",
    hours: 8,
  };
  expect(await (await submit()).json()).toEqual({ minutes: 485 });
  result = { ...apple, period: "other" };
  expect((await submit()).status).toBe(400);
  globalThis.fetch = (async () => {
    throw new Error("private image data");
  }) as unknown as typeof fetch;
  const failure = await submit();
  expect(failure.status).toBe(503);
  expect(await failure.text()).not.toContain("private image data");
  expect(await db.sleepEntry.findMany({ where: { circleId } })).toEqual([
    { userId, circleId, wakeDate: requireDateKey(day), minutes: 485 },
  ]);
  expect(await db.mediaUpload.count({ where: { circleId } })).toBe(0);
  expect(await db.post.count({ where: { circleId } })).toBe(0);
  const view = await sleepBoard(peer, circleId, zone);
  expect(view.members.find((p) => p.userId === userId)?.minutes).toBe(485);
  expect(view.average).toBeNull();
  await db.sleepEntry.createMany({
    data: [
      {
        userId,
        circleId,
        wakeDate: requireDateKey(shiftDateKey(day, -1)),
        minutes: 395,
      },
      { userId: peer, circleId, wakeDate: requireDateKey(day), minutes: 410 },
    ],
  });
  await db.userBlock.create({ data: { blockerId: peer, blockedId: userId } });
  const board = await (await GET(new Request(url))).json();
  expect(board.members.map((p: { userId: string }) => p.userId)).toEqual([
    userId,
  ]);
  expect(board.average).toBe(440);
  expect(board.history).toHaveLength(7);
  expect((await DELETE(new Request(url, { method: "DELETE" }))).ok).toBe(true);
  await db.membership.delete({
    where: { userId_circleId: { userId, circleId } },
  });
  expect(await db.sleepEntry.findMany({ where: { circleId } })).toEqual([
    { userId: peer, circleId, wakeDate: requireDateKey(day), minutes: 410 },
  ]);
}, 15000);
