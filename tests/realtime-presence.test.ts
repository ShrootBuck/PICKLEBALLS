import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  type PresenceMessage,
  presenceGraceMs,
  presenceLeaseMs,
  presenceMessageSchema,
  RealtimePresence,
} from "@/lib/realtime-presence";

function setup() {
  let now = 1000;
  const sent: PresenceMessage[] = [];
  let changes = 0;
  const presence = new RealtimePresence(
    randomUUID(),
    (message) => sent.push(message),
    () => changes++,
    () => now,
  );
  return {
    presence,
    sent,
    changes: () => changes,
    advance: (ms: number) => {
      now += ms;
      presence.sweep();
    },
  };
}

test("active devices take priority over idle ones; only the last connection going away starts the grace period", () => {
  const { presence, advance } = setup();
  const first = presence.join("alice");
  const second = presence.join("alice");
  first.setStatus("idle");
  expect(presence.snapshot()).toEqual({
    onlineUserIds: ["alice"],
    idleUserIds: [],
  });
  second.leave();
  expect(presence.snapshot()).toEqual({
    onlineUserIds: [],
    idleUserIds: ["alice"],
  });
  first.leave();
  advance(presenceGraceMs - 1);
  expect(presence.snapshot().idleUserIds).toEqual(["alice"]);
  advance(1);
  expect(presence.snapshot()).toEqual({ onlineUserIds: [], idleUserIds: [] });
  first.setStatus("online");
  second.leave();
  expect(presence.snapshot().onlineUserIds).toEqual([]);
});

test("a quick reconnect cancels the pending offline transition without broadcasting a flicker", () => {
  const { presence, advance, changes } = setup();
  presence.join("alice").leave();
  const before = changes();
  advance(5000);
  presence.join("alice");
  advance(presenceGraceMs);
  expect(presence.snapshot().onlineUserIds).toEqual(["alice"]);
  expect(changes()).toBe(before);
});

test("merges multiple server instances and expires crashed peers without an offline notification", () => {
  const { presence, advance } = setup();
  const local = presence.join("alice");
  local.setStatus("idle");
  const peer = randomUUID();
  presence.receive({
    type: "lease",
    instance: peer,
    userId: "alice",
    status: "online",
  });
  presence.receive({
    type: "lease",
    instance: peer,
    userId: "bob",
    status: "idle",
  });
  expect(presence.snapshot()).toEqual({
    onlineUserIds: ["alice"],
    idleUserIds: ["bob"],
  });
  advance(presenceLeaseMs - 1);
  presence.heartbeat();
  advance(1);
  expect(presence.snapshot()).toEqual({
    onlineUserIds: [],
    idleUserIds: ["alice"],
  });
});

test("sync requests replay current leases; heartbeats do not emit unchanged browser snapshots", () => {
  const { presence, sent, changes } = setup();
  presence.join("alice");
  const before = changes();
  sent.length = 0;
  presence.receive({ type: "sync", instance: randomUUID() });
  expect(sent).toEqual([
    {
      type: "lease",
      instance: presence.instance,
      userId: "alice",
      status: "online",
    },
  ]);
  presence.heartbeat();
  expect(changes()).toBe(before);
});

test("an offline message for one server cannot clear a user's other active device", () => {
  const { presence, advance } = setup();
  const peer = randomUUID();
  presence.join("alice");
  presence.receive({
    type: "lease",
    instance: peer,
    userId: "alice",
    status: "idle",
  });
  presence.receive({
    type: "lease",
    instance: peer,
    userId: "alice",
    status: "offline",
  });
  advance(presenceGraceMs);
  expect(presence.snapshot()).toEqual({
    onlineUserIds: ["alice"],
    idleUserIds: [],
  });
});

test("only bounded internal lease messages are accepted", () => {
  expect(
    presenceMessageSchema.safeParse({
      type: "lease",
      instance: randomUUID(),
      userId: "a",
      status: "invisible",
    }).success,
  ).toBe(false);
  expect(
    presenceMessageSchema.safeParse({
      type: "lease",
      instance: randomUUID(),
      userId: "a".repeat(201),
      status: "online",
    }).success,
  ).toBe(false);
});
