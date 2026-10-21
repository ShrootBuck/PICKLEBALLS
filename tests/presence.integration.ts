import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { createRequire } from "node:module";
import type NodeWebSocket from "ws";
import { presenceGraceMs } from "@/lib/realtime-presence";
import type { RealtimeFrame } from "@/lib/realtime-protocol";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use bun run test:integration against disposable Postgres.");
const ws = createRequire(import.meta.url)(
  "../node_modules/ws/index.js",
) as typeof import("ws");
mock.module("ws", () => ws);
mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const id = headers.get("x-test-user");
        return id
          ? { user: { id }, session: { id: `presence-session-${id}` } }
          : null;
      },
    },
  },
}));
const { getPrisma } = await import("@/lib/prisma");
const { getRealtimeHub, RealtimeHub } = await import("@/lib/realtime-server");
const { createRealtimeWebSocketServer } = await import(
  "@/lib/realtime-websocket-server"
);
const db = getPrisma();
const hub = getRealtimeHub();
const remote = new RealtimeHub();
let server: Awaited<ReturnType<typeof createRealtimeWebSocketServer>>;
let url: string;
const clients: NodeWebSocket[] = [];
const cleanup: (() => void)[] = [];
const alice = "presence-alice",
  bob = "presence-bob",
  stranger = "presence-stranger";
async function until(predicate: () => boolean, timeout = 5000) {
  const end = Date.now() + timeout;
  while (!predicate() && Date.now() < end) await Bun.sleep(20);
  expect(predicate()).toBe(true);
}
async function open(userId: string) {
  const socket = new ws.WebSocket(url, {
    headers: {
      origin: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3317",
      "x-test-user": userId,
    },
  });
  clients.push(socket);
  const frames: RealtimeFrame[] = [];
  socket.on("message", (data) => frames.push(JSON.parse(data.toString())));
  await until(() => frames.some((frame) => frame.type === "presence"));
  return {
    socket,
    frames,
    snapshot: () => {
      const snapshot = frames.findLast((frame) => frame.type === "presence");
      if (!snapshot) throw new Error("Presence snapshot missing");
      return snapshot;
    },
  };
}
let viewer: Awaited<ReturnType<typeof open>>;
beforeAll(async () => {
  await db.user.createMany({
    data: [alice, bob, stranger].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  await db.circle.create({
    data: { id: "presence-circle", name: "Presence", slug: "presence-circle" },
  });
  await db.membership.createMany({
    data: [alice, bob].map((userId) => ({
      userId,
      circleId: "presence-circle",
    })),
  });
  await db.session.createMany({
    data: [alice, bob, stranger].map((userId) => ({
      id: `presence-session-${userId}`,
      token: `presence-token-${userId}`,
      userId,
      expiresAt: new Date(Date.now() + 3600_000),
    })),
  });
  server = await createRealtimeWebSocketServer(0);
  const address = server.server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  url = `ws://127.0.0.1:${address.port}/api/realtime`;
  viewer = await open(alice);
});
afterAll(async () => {
  for (const socket of clients) socket.terminate();
  await server?.close();
  for (const fn of cleanup) fn();
  await remote.close();
  await hub.close();
  await db.$disconnect();
});

test("authenticated sockets broadcast automatic status, scoped to social access", async () => {
  const peer = await open(bob);
  const outsider = await open(stranger);
  await until(() => viewer.snapshot().onlineUserIds.includes(bob));
  expect(
    viewer.frames.some((frame) => frame.type === "ready" && frame.presence),
  ).toBe(true);
  expect(viewer.snapshot().onlineUserIds).not.toContain(stranger);
  expect(outsider.snapshot().onlineUserIds).toEqual([stranger]);
  peer.socket.send(JSON.stringify({ type: "presence", status: "idle" }));
  await until(() => viewer.snapshot().idleUserIds.includes(bob));
  expect(viewer.snapshot().onlineUserIds).not.toContain(bob);
  const second = await open(bob);
  await until(() => viewer.snapshot().onlineUserIds.includes(bob));
  second.socket.close();
  await until(() => viewer.snapshot().idleUserIds.includes(bob));
  peer.socket.close();
  await until(
    () => !viewer.snapshot().idleUserIds.includes(bob),
    presenceGraceMs + 3000,
  );
}, 20_000);

test("separate web processes exchange leases and keep another device online", async () => {
  const frames: RealtimeFrame[] = [];
  cleanup.push(remote.subscribe(bob, (frame) => frames.push(frame)));
  const device = remote.trackPresence(bob);
  cleanup.push(device.leave);
  await until(() =>
    frames.some(
      (frame) =>
        frame.type === "presence" && frame.onlineUserIds.includes(alice),
    ),
  );
  await until(() => viewer.snapshot().onlineUserIds.includes(bob));
  const local = await open(bob);
  local.socket.close();
  device.setStatus("idle");
  // The other process's recently closed online socket has a short grace period.
  await until(
    () => viewer.snapshot().idleUserIds.includes(bob),
    presenceGraceMs + 3000,
  );
  device.setStatus("online");
  await until(() => viewer.snapshot().onlineUserIds.includes(bob));
}, 20_000);

test("membership removal immediately removes presence access, and rejoining restores it", async () => {
  await db.membership.delete({
    where: { userId_circleId: { userId: bob, circleId: "presence-circle" } },
  });
  await until(() => !viewer.snapshot().onlineUserIds.includes(bob));
  await db.membership.create({
    data: { userId: bob, circleId: "presence-circle" },
  });
  await until(() => viewer.snapshot().onlineUserIds.includes(bob));
});

test("existing direct conversations keep their participants visible outside a shared circle", async () => {
  await db.directConversation.create({
    data: { userAId: alice, userBId: stranger },
  });
  // Creation alone has no message trigger; a new socket also resyncs the audience.
  const refreshed = await open(alice);
  await until(() => refreshed.snapshot().onlineUserIds.includes(stranger));
  refreshed.socket.close();
});

test("revoked sessions close their sockets and stop counting as present", async () => {
  const peer = await open(stranger);
  await db.session.delete({ where: { id: `presence-session-${stranger}` } });
  await until(() => peer.socket.readyState === ws.WebSocket.CLOSED);
  await until(
    () => !viewer.snapshot().onlineUserIds.includes(stranger),
    presenceGraceMs + 3000,
  );
}, 20_000);
