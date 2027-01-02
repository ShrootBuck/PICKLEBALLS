import { afterEach, expect, test } from "bun:test";
import {
  RealtimeConnection,
  type RealtimeStatus,
} from "@/lib/realtime-connection";
import type { RealtimeFrame } from "@/lib/realtime-protocol";

const original = globalThis.WebSocket;
class FakeSocket {
  static OPEN = 1;
  static sockets: FakeSocket[] = [];
  readyState = 1;
  bufferedAmount = 0;
  sent: string[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(_url: string) {
    FakeSocket.sockets.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  receive(frame: RealtimeFrame) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}
const connections: RealtimeConnection[] = [];
function setup() {
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  const frames: RealtimeFrame[] = [];
  const statuses: RealtimeStatus[] = [];
  const connection = new RealtimeConnection(
    "ws://localhost/api/realtime",
    (frame) => frames.push(frame),
    (status) => statuses.push(status),
  );
  connections.push(connection);
  connection.setActive(true);
  const socket = FakeSocket.sockets.at(-1);
  if (!socket) throw new Error("No socket created");
  return { connection, socket, frames, statuses };
}
afterEach(() => {
  for (const connection of connections) connection.dispose();
  connections.length = 0;
  FakeSocket.sockets.length = 0;
  globalThis.WebSocket = original;
});

test("commands wait for database-ready, and a new connection resyncs after a drop", async () => {
  const { connection, socket, frames, statuses } = setup();
  expect(connection.send({ type: "presence", status: "online" })).toBe(false);
  socket.receive({ type: "ready" });
  expect(connection.live).toBe(true);
  socket.drop();
  expect(connection.live).toBe(false);
  expect(frames.at(-1)?.type).toBe("reconnect");
  await Bun.sleep(700);
  const next = FakeSocket.sockets.at(-1);
  expect(next).not.toBe(socket);
  socket.receive({ type: "signed-out" }); // A late old-socket frame is ignored.
  next?.receive({ type: "ready" });
  expect(connection.live).toBe(true);
  expect(statuses.at(-1)).toBe("live");
  expect(frames.filter((frame) => frame.type === "ready")).toHaveLength(2);
});

test("pause disconnects, resume opens a fresh socket, and sign-out stops retries", async () => {
  const { connection, socket } = setup();
  socket.receive({ type: "ready" });
  connection.setActive(false);
  socket.drop();
  await Bun.sleep(700);
  expect(FakeSocket.sockets).toHaveLength(1);
  connection.setActive(true);
  expect(FakeSocket.sockets).toHaveLength(2);
  FakeSocket.sockets.at(-1)?.receive({ type: "signed-out" });
  connection.setActive(true);
  await Bun.sleep(700);
  expect(FakeSocket.sockets).toHaveLength(2);
});
