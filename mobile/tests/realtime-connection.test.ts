import { afterEach, expect, jest, mock, test } from "bun:test";
import type { RealtimeEvent } from "../../lib/realtime-types";
import { createRealtimeTransport } from "../src/data/realtime-transport";

class Socket {
  sent: string[] = [];
  closed = false;
  onmessage?: (message: { data: unknown }) => void;
  onclose?: (event: { code: number }) => void;
  onerror?: () => void;
  receive(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
    this.onclose?.({ code: 1000 });
  }
}

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
  jest.useRealTimers();
});

function setup(getHeaders = async () => ({})) {
  jest.useFakeTimers();
  const sockets: Socket[] = [];
  const status: string[] = [];
  const reasons: string[] = [];
  const frames: RealtimeEvent[] = [];
  const client = createRealtimeTransport({
    getHeaders,
    open() {
      const socket = new Socket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    onStatus: (value) => status.push(value),
    onFrame: (frame) => frames.push(frame),
    onCatchUp: (reason) => reasons.push(reason),
  });
  cleanup.push(client.dispose);
  client.setActive(true);
  return { client, sockets, status, reasons, frames };
}

test("only database ready sets live, malformed events and duplicate readiness are harmless", async () => {
  const { sockets, status, reasons, frames } = setup();
  await Promise.resolve();
  const socket = sockets[0];
  socket.receive({ type: "ping" });
  socket.onmessage?.({ data: "not JSON" });
  socket.receive({ type: "refresh", circleId: 3 });
  expect(status).toEqual(["connecting"]);
  expect(socket.sent).toEqual([]);
  socket.receive({ type: "ready" });
  socket.receive({ type: "ready" });
  expect(socket.sent.map((data) => JSON.parse(data))).toEqual([
    { type: "presence", status: "online" },
  ]);
  expect(status).toEqual(["connecting", "live"]);
  socket.receive({ type: "refresh", resources: ["future-resource"] });
  socket.receive({ type: "refresh", circleId: "other", resources: ["feed"] });
  expect(frames).toEqual([
    { type: "refresh", resources: undefined },
    { type: "refresh", circleId: "other", resources: ["feed"] },
  ]);
  jest.advanceTimersByTime(35_000);
  socket.receive({ type: "ping" });
  jest.advanceTimersByTime(35_000);
  expect(reasons).toEqual(["ready"]);
  expect(socket.closed).toBe(false);
  jest.advanceTimersByTime(10_500);
  await Promise.resolve();
  expect(socket.closed).toBe(true);
  sockets[1].receive({ type: "ready" });
  expect(reasons).toEqual(["ready", "reconnected"]);
});

test("stale credential reads and socket callbacks cannot replace or sign out a newer session", async () => {
  const first = Promise.withResolvers<Record<string, string>>();
  let count = 0;
  const { client, sockets, reasons, frames } = setup(() =>
    count++ === 0 ? first.promise : Promise.resolve({}),
  );
  client.setNetwork({ type: "WIFI" });
  client.setNetwork({ type: "CELLULAR" });
  first.resolve({});
  await Promise.resolve();
  expect(sockets).toHaveLength(1);
  sockets[0].receive({ type: "ready" });
  sockets[0].receive({ type: "reconnect" });
  sockets[0].onerror?.();
  jest.advanceTimersByTime(500);
  await Promise.resolve();
  expect(sockets).toHaveLength(2);
  sockets[0].receive({ type: "signed-out" });
  sockets[1].receive({ type: "ready" });
  expect(reasons).toEqual(["network", "reconnected"]);
  sockets[1].onclose?.({ code: 4001 });
  client.setActive(false);
  client.setActive(true);
  jest.advanceTimersByTime(60_000);
  await Promise.resolve();
  expect(frames).toEqual([{ type: "signed-out" }]);
  expect(count).toBe(3);
});

test("handshake timeout and blocked upgrades use a bounded fallback until ready", async () => {
  const { sockets, reasons, status } = setup();
  await Promise.resolve();
  sockets[0].receive({ type: "ping" });
  jest.advanceTimersByTime(12_500);
  await Promise.resolve();
  expect(sockets[0].closed).toBe(true);
  expect(status).toEqual(["connecting", "retry", "connecting"]);
  sockets[1].onerror?.();
  jest.advanceTimersByTime(20_000);
  await Promise.resolve();
  expect(reasons).toEqual(["fallback", "fallback"]);
  sockets.at(-1)?.receive({ type: "ready" });
  jest.advanceTimersByTime(30_000);
  expect(reasons).toEqual(["fallback", "fallback", "reconnected"]);
});

test("pause and loss of connectivity stop all timers, resume catches up once", async () => {
  const { client, sockets, reasons, status } = setup();
  await Promise.resolve();
  sockets[0].onerror?.();
  client.setActive(false);
  client.setNetwork({ type: "NONE" });
  jest.advanceTimersByTime(90_000);
  client.setActive(true);
  expect(status.at(-1)).toBe("offline");
  jest.advanceTimersByTime(90_000);
  client.setNetwork({ type: "WIFI" });
  client.setNetwork({ type: "WIFI" });
  await Promise.resolve();
  expect(sockets).toHaveLength(2);
  sockets[1].receive({ type: "ready" });
  client.setActive(false);
  expect(sockets[1].closed).toBe(true);
  client.setActive(true);
  await Promise.resolve();
  sockets[2].receive({ type: "ready" });
  expect(reasons).toEqual(["network", "foreground"]);
  client.dispose();
  jest.advanceTimersByTime(90_000);
  await Promise.resolve();
  expect(sockets).toHaveLength(3);
});

test("a rejected keychain read retries with fresh credentials", async () => {
  const read = mock(async () => ({}));
  read.mockRejectedValueOnce(new Error("locked"));
  const { status, sockets } = setup(read);
  await Promise.resolve();
  expect(status.at(-1)).toBe("retry");
  jest.advanceTimersByTime(500);
  await Promise.resolve();
  expect(read).toHaveBeenCalledTimes(2);
  expect(sockets).toHaveLength(1);
});

test("native starts offline, uses authenticated headers and ignores stale reachability after resume", async () => {
  const origin = "https://example.invalid";
  const cookie = "session=fixture; pb_active_circle=selected";
  const credentials = mock(async (id: string) => ({
    Cookie: cookie,
    Origin: origin,
    "x-pb-circle": id,
  }));
  const connections: unknown[][] = [];
  const original = globalThis.WebSocket;
  globalThis.WebSocket = class extends Socket {
    constructor(...args: unknown[]) {
      super();
      connections.push(args);
    }
  } as unknown as typeof WebSocket;
  cleanup.push(() => {
    globalThis.WebSocket = original;
  });
  let network!: (state: { type: string }) => void;
  let activate!: (state: string) => void;
  const remove = mock(() => {});
  const delayed = Promise.withResolvers<{ type: string }>();
  const reachability = mock(() => delayed.promise);
  reachability.mockResolvedValueOnce({ type: "NONE" });
  mock.module("../src/data/api", () => ({ apiOrigin: origin, credentials }));
  mock.module("react-native", () => ({
    Platform: { OS: "ios" },
    AppState: {
      currentState: "active",
      addEventListener(_event: string, callback: typeof activate) {
        activate = callback;
        return { remove };
      },
    },
  }));
  mock.module("expo-network", () => ({
    getNetworkStateAsync: reachability,
    addNetworkStateListener(callback: typeof network) {
      network = callback;
      return { remove };
    },
  }));
  const { startRealtime } = await import("../src/data/realtime-connection");
  jest.useFakeTimers();
  const statuses: string[] = [];
  const stop = startRealtime({
    circleId: "selected",
    onFrame() {},
    onCatchUp() {},
    onStatus: (status) => statuses.push(status),
  });
  await Promise.resolve();
  jest.advanceTimersByTime(30_000);
  expect(credentials).not.toHaveBeenCalled();
  activate("background");
  activate("active");
  network({ type: "WIFI" });
  delayed.resolve({ type: "NONE" });
  await Promise.resolve();
  expect(statuses).toEqual(["offline", "paused", "connecting"]);
  expect(connections).toEqual([
    [
      "wss://example.invalid/api/realtime",
      undefined,
      {
        headers: { Origin: origin, Cookie: cookie, "x-pb-circle": "selected" },
      },
    ],
  ]);
  stop();
  expect(remove).toHaveBeenCalledTimes(2);
});
