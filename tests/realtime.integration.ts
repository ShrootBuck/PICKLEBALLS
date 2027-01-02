import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { Client } from "pg";
import type NodeWebSocket from "ws";
import type { RealtimeFrame } from "@/lib/realtime-protocol";
import type { RealtimeResource } from "@/lib/realtime-resources";
import type { RealtimeEvent } from "@/lib/realtime-types";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error(
    "Run with bun run test:integration against disposable Postgres.",
  );
// Exercise the actual Node production library, not Bun's built-in ws shim.
const ws = createRequire(import.meta.url)(
  "../node_modules/ws/index.js",
) as typeof import("ws");
const WebSocket = ws.WebSocket;
mock.module("ws", () => ws);
mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const id = headers.get("x-test-user");
        return id
          ? { user: { id }, session: { id: `rt-session-${id}` } }
          : null;
      },
    },
  },
}));
const { getPrisma } = await import("@/lib/prisma");
const { getRealtimeHub } = await import("@/lib/realtime-server");
const { createRealtimeWebSocketServer } = await import(
  "@/lib/realtime-websocket-server"
);
let server: Awaited<ReturnType<typeof createRealtimeWebSocketServer>>;
let socketUrl: string;
const clients: NodeWebSocket[] = [];
async function openSocket(userId: string) {
  const socket = new WebSocket(socketUrl, {
    headers: {
      origin: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3317",
      "x-test-user": userId,
    },
  });
  clients.push(socket);
  const frames: RealtimeFrame[] = [];
  socket.on("message", (data) => frames.push(JSON.parse(data.toString())));
  await until(() => frames.some((frame) => frame.type === "ready"));
  return { socket, frames };
}
const db = getPrisma();
const hub = getRealtimeHub();
const writer = new Client({ connectionString: process.env.DATABASE_URL });
const a = "rt-a",
  b = "rt-b",
  outsider = "rt-outsider",
  circle = "rt-circle";
const events = new Map<string, RealtimeEvent[]>();
const unsubscribers: (() => void)[] = [];
async function until(predicate: () => boolean) {
  const end = Date.now() + 3000;
  while (!predicate() && Date.now() < end) await Bun.sleep(20);
  expect(predicate()).toBe(true);
}
function clear() {
  for (const list of events.values()) list.length = 0;
}
beforeAll(async () => {
  await db.user.createMany({
    data: [a, b, outsider].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  await db.circle.create({
    data: { id: circle, name: "Realtime", slug: circle },
  });
  await db.membership.createMany({
    data: [a, b].map((userId) => ({ userId, circleId: circle })),
  });
  await db.session.createMany({
    data: [a, b, outsider].map((userId) => ({
      id: `rt-session-${userId}`,
      userId,
      token: `rt-token-${userId}`,
      expiresAt: new Date(Date.now() + 3600_000),
    })),
  });
  server = await createRealtimeWebSocketServer(0);
  const address = server.server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing test port");
  socketUrl = `ws://127.0.0.1:${address.port}/api/realtime`;
  await writer.connect();
  for (const user of [a, b, outsider]) {
    const list: RealtimeEvent[] = [];
    events.set(user, list);
    unsubscribers.push(
      hub.subscribe(user, (event) => {
        // Presence has its own audience/lifecycle coverage in presence.integration.ts.
        if (event.type !== "presence") list.push(event);
      }),
    );
  }
  await until(() =>
    [...events.values()].every((list) =>
      list.some((event) => event.type === "ready"),
    ),
  );
  clear();
});
afterAll(async () => {
  for (const client of clients) client.terminate();
  await server?.close();
  for (const unsubscribe of unsubscribers) unsubscribe();
  await hub.close();
  await writer.end();
  await db.$disconnect();
});

test("only committed changes reach current circle members, including changes from a separate worker connection", async () => {
  clear();
  await writer.query("BEGIN");
  await writer.query('UPDATE "Circle" SET name = $1 WHERE id = $2', [
    "Rolled back",
    circle,
  ]);
  await Bun.sleep(120);
  expect(events.get(a)).toEqual([]);
  await writer.query("ROLLBACK");
  await Bun.sleep(120);
  expect(events.get(a)).toEqual([]);
  await writer.query('UPDATE "Circle" SET name = $1 WHERE id = $2', [
    "Committed",
    circle,
  ]);
  await until(() =>
    (events.get(a) ?? []).some((event) => event.type === "refresh"),
  );
  expect(events.get(b)).toContainEqual({
    type: "refresh",
    circleId: circle,
    resources: ["circles"],
  });
  expect(events.get(outsider)).toEqual([]);
});

test("private streaks and processing updates stay owner-scoped", async () => {
  clear();
  await db.streak.create({
    data: {
      id: "rt-private",
      userId: a,
      circleId: circle,
      title: "Private",
      kind: "BUILD",
      visibility: "PRIVATE",
    },
  });
  await db.mediaUpload.create({
    data: {
      id: `i_${randomUUID()}`,
      ownerId: a,
      circleId: circle,
      mimeType: "image/png",
      sizeBytes: 32,
      objectKey: `rt/${randomUUID()}`,
    },
  });
  await until(() =>
    (events.get(a) ?? []).some((event) => event.type === "media"),
  );
  expect(events.get(a)).toContainEqual({
    type: "refresh",
    resources: ["streaks", "feed"],
  });
  expect(events.get(b)).toEqual([]);
  expect(events.get(outsider)).toEqual([]);
});

test("connected clients see shared changes while private alerts, repeat schedules and media stay scoped", async () => {
  const [author, peer, external] = await Promise.all(
    [a, b, outsider].map(openSocket),
  );
  const received = (
    frames: RealtimeFrame[],
    circleId: string | undefined,
    ...resources: RealtimeResource[]
  ) =>
    frames.some(
      (frame) =>
        frame.type === "refresh" &&
        frame.circleId === circleId &&
        resources.every((resource) => frame.resources?.includes(resource)),
    );
  try {
    const day = new Date();
    await db.$transaction([
      db.commitment.create({
        data: {
          userId: a,
          circleId: circle,
          day,
          title: "Read",
          dueAt: new Date(Date.now() + 3600_000),
          requiredApprovals: 1,
        },
      }),
      db.activityEvent.create({
        data: {
          circleId: circle,
          actorId: a,
          kind: "TASK_CREATED",
          summary: "Read",
        },
      }),
      db.notification.create({
        data: {
          recipientId: b,
          actorId: a,
          circleId: circle,
          kind: "TASK_CREATED",
          title: "Read",
          body: "Read today",
        },
      }),
    ]);
    await until(
      () =>
        [author, peer].every(({ frames }) =>
          received(frames, circle, "tasks", "feed", "activity"),
        ) && received(peer.frames, undefined, "notifications"),
    );
    await db.recurringTask.create({
      data: {
        userId: a,
        circleId: circle,
        title: "Run",
        weekdays: [1, 2],
        scheduledThrough: day,
      },
    });
    await until(() => received(author.frames, undefined, "feed", "tasks"));
    await db.user.update({ where: { id: a }, data: { name: "Changed name" } });
    await until(() => received(peer.frames, circle, "profile"));
    await db.membership.update({
      where: { userId_circleId: { userId: b, circleId: circle } },
      data: { role: "OWNER" },
    });
    await until(
      () =>
        received(author.frames, circle, "circles") &&
        received(peer.frames, undefined, "circles"),
    );
    const upload = await db.mediaUpload.create({
      data: {
        id: `i_${randomUUID()}`,
        ownerId: a,
        circleId: circle,
        mimeType: "image/png",
        sizeBytes: 32,
        objectKey: `rt/${randomUUID()}`,
      },
    });
    await until(() => author.frames.some((frame) => frame.type === "media"));
    expect(received(author.frames, undefined, "notifications")).toBe(false);
    author.frames.length = 0;
    await db.mediaUpload.update({
      where: { id: upload.id },
      data: { ready: true, progress: 100 },
    });
    await until(() => author.frames.some((frame) => frame.type === "media"));
    expect(received(peer.frames, undefined, "tasks")).toBe(false);
    expect(peer.frames.some((frame) => frame.type === "media")).toBe(false);
    expect(
      external.frames.some(
        (frame) => frame.type === "refresh" || frame.type === "media",
      ),
    ).toBe(false);
  } finally {
    for (const { socket } of [author, peer, external]) socket.terminate();
  }
});

test("membership revocation refreshes the removed user but cuts off later circle events", async () => {
  clear();
  await db.membership.delete({
    where: { userId_circleId: { userId: b, circleId: circle } },
  });
  await until(() =>
    (events.get(b) ?? []).some((event) => event.type === "refresh"),
  );
  await Bun.sleep(100);
  clear();
  await writer.query('UPDATE "Circle" SET name = $1 WHERE id = $2', [
    "After removal",
    circle,
  ]);
  await until(() =>
    (events.get(a) ?? []).some((event) => event.type === "refresh"),
  );
  expect(events.get(b)).toEqual([]);
  expect(events.get(outsider)).toEqual([]);
});

test("WebSocket upgrades reject missing auth and cross-origin connections", async () => {
  async function rejected(headers: Record<string, string>) {
    return new Promise<number>((resolve, reject) => {
      const socket = new WebSocket(socketUrl, { headers });
      socket.on("unexpected-response", (_request, response) => {
        response.resume();
        socket.terminate();
        resolve(response.statusCode ?? 0);
      });
      socket.on("open", () => {
        socket.terminate();
        reject(new Error("Unexpected upgrade"));
      });
      socket.on("error", () => {});
    });
  }
  expect(
    await rejected({
      origin: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3317",
    }),
  ).toBe(401);
  expect(
    await rejected({ origin: "https://attacker.invalid", "x-test-user": a }),
  ).toBe(403);
  expect(await rejected({ "x-test-user": a })).toBe(403);
});

test("active circle updates reach authenticated sockets", async () => {
  const { socket, frames } = await openSocket(a);
  try {
    await writer.query('UPDATE "Circle" SET name = $1 WHERE id = $2', [
      "Socket refresh",
      circle,
    ]);
    await until(() =>
      frames.some(
        (frame) =>
          frame.type === "refresh" &&
          frame.circleId === circle &&
          frame.resources?.includes("circles"),
      ),
    );
  } finally {
    socket.terminate();
    await until(() => socket.readyState === WebSocket.CLOSED);
  }
});

test("revoking a session immediately closes its open socket", async () => {
  const { socket, frames } = await openSocket(b);
  await db.session.delete({ where: { id: `rt-session-${b}` } });
  await until(() => frames.some((frame) => frame.type === "signed-out"));
  await until(() => socket.readyState === WebSocket.CLOSED);
});

test("oversized or invalid commands close the socket instead of allocating unbounded work", async () => {
  for (const value of [
    '{"type":"watch-thread"}',
    '{"type":"arbitrary-command"}',
    "x".repeat(5000),
  ]) {
    const { socket } = await openSocket(a);
    socket.send(value);
    await until(() => socket.readyState === WebSocket.CLOSED);
  }
});

test("a user cannot accumulate unlimited connections and released slots can reconnect", async () => {
  const slots: (() => void)[] = [];
  try {
    // One subscription for this user is already held by the test observer.
    for (let index = 0; index < 11; index++)
      slots.push(hub.subscribe(a, () => {}));
    const socket = new WebSocket(socketUrl, {
      headers: {
        origin: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3317",
        "x-test-user": a,
      },
    });
    clients.push(socket);
    await until(() => socket.readyState === WebSocket.CLOSED);
    slots.pop()?.();
    const allowed = await openSocket(a);
    allowed.socket.terminate();
  } finally {
    for (const unsubscribe of slots) unsubscribe();
  }
});

test("a database listener disconnect closes sockets and a new subscription gets a fresh ready signal", async () => {
  clear();
  await writer.query(
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'pickleballs-realtime' AND datname = current_database()",
  );
  await until(() =>
    (events.get(a) ?? []).some((event) => event.type === "reconnect"),
  );
  const received: RealtimeEvent[] = [];
  const unsubscribe = hub.subscribe(a, (event) => received.push(event));
  await until(() => received.some((event) => event.type === "ready"));
  unsubscribe();
});
