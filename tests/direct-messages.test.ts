import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  type DirectMessageItem,
  directMessageSchema,
  directReactionSchema,
  groupMessageReceipts,
  isEmojiOnly,
  mergeDirectMessages,
  mergeGroupReaders,
  messageReceipts,
  threadPlacements,
} from "@/lib/direct-message-types";
import { reactionEmojiData } from "@/lib/reaction-emoji-data";

test("reactions accept one complete emoji, including flags, tones, and joined sequences", () => {
  for (const emoji of [
    "🦦",
    "❤",
    "❤️",
    "👍🏿",
    "🇺🇸",
    "1️⃣",
    "🧑🏽‍🚀",
    "👩🏽‍❤️‍💋‍👨🏻",
    "🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}",
    null,
  ]) {
    expect(directReactionSchema.safeParse({ emoji }).success).toBe(true);
  }
  for (const emoji of [
    "",
    "hello",
    "1",
    "🇺",
    "🔥🔥",
    "🔥\n",
    " 🔥",
    "🔥 hi",
    "🧑‍",
    "🔥".repeat(1000),
  ]) {
    expect(directReactionSchema.safeParse({ emoji }).success).toBe(false);
  }
});

test("every picker emoji and skin variant fits the reaction API and database", () => {
  expect(reactionEmojiData.emojis.length).toBeGreaterThan(1800);
  for (const item of reactionEmojiData.emojis) {
    for (const emoji of [item.emoji, ...Object.values(item.skins ?? {})]) {
      expect(directReactionSchema.safeParse({ emoji }).success).toBe(true);
      expect([...emoji].length).toBeLessThanOrEqual(16);
    }
  }
});

test("group read markers appear once at the exact loaded boundary, excluding the viewer", () => {
  const reader = (id: string, readThrough: number) => ({
    person: { id, name: id, image: null, initials: id },
    readThrough,
  });
  const readers = [
    reader("me", 3),
    reader("a", 1),
    reader("b", 3),
    reader("c", 3),
    reader("unread", 0),
    reader("unloaded", 2),
    reader("ahead", 5),
  ];
  // A deleted message remains a tombstone and retains its exact read boundary.
  const messages = [
    { id: "first", sequence: 1 },
    { id: "deleted", sequence: 3 },
  ];
  const receipts = groupMessageReceipts(messages, readers, "me");
  expect(
    [...receipts].map(([id, people]) => [
      id,
      people.map((person) => person.id),
    ]),
  ).toEqual([
    ["first", ["a"]],
    ["deleted", ["b", "c"]],
  ]);
  expect(groupMessageReceipts([], readers, "me").size).toBe(0);
  const advanced = mergeGroupReaders(readers, [reader("a", 3), reader("b", 1)]);
  expect(advanced?.map((person) => person.readThrough)).toEqual([3, 3]);
  expect([
    ...groupMessageReceipts(messages, advanced ?? [], "me").keys(),
  ]).toEqual(["deleted"]);
  expect(mergeGroupReaders(readers, undefined)).toEqual(readers);
  expect(mergeGroupReaders(readers, [])).toEqual([]);
});

test("blank messages, excessive text, duplicate files, and invalid attachment ids are rejected", () => {
  const base = { clientId: randomUUID(), body: "hello", mediaIds: [] };
  expect(directMessageSchema.safeParse({ ...base, body: " \n " }).success).toBe(
    false,
  );
  expect(
    directMessageSchema.safeParse({ ...base, body: "x".repeat(4001) }).success,
  ).toBe(false);
  expect(
    directMessageSchema.safeParse({ ...base, mediaIds: ["not-media"] }).success,
  ).toBe(false);
  const file = `i_${randomUUID()}`;
  expect(
    directMessageSchema.safeParse({ ...base, body: "", mediaIds: [file] })
      .success,
  ).toBe(true);
  expect(
    directMessageSchema.safeParse({ ...base, mediaIds: [file, file] }).success,
  ).toBe(false);
});

test("an older fetch cannot resurrect a deleted message or undo a reaction; new messages sort by sequence", () => {
  const original: DirectMessageItem = {
    id: "a",
    clientId: randomUUID(),
    senderId: "user",
    sender: { id: "user", name: "User", image: null, initials: "U" },
    sequence: 1,
    revision: 1,
    body: "hello",
    mediaIds: [],
    createdAt: "2026-10-14T20:00:00Z",
    deletedAt: null,
    reactions: [],
    replyTo: null,
  };
  const deleted = {
    ...original,
    revision: 3,
    body: "",
    deletedAt: "2026-10-14T21:00:00Z",
  };
  const newer = { ...original, id: "b", sequence: 2, revision: 2 };
  expect(mergeDirectMessages([deleted], [newer, original])).toEqual([
    deleted,
    newer,
  ]);
  // Reacting to an unseen old message cannot skip the unloaded middle history.
  expect(mergeDirectMessages([newer], [deleted], "updates")).toEqual([newer]);
  expect(mergeDirectMessages([newer], [deleted], "history")).toEqual([
    deleted,
    newer,
  ]);
});

test("read receipts keep the last seen boundary alongside newer unread sends", () => {
  const message = (
    id: string,
    sequence: number,
    senderId = "me",
    deletedAt: string | null = null,
  ): DirectMessageItem => ({
    id,
    clientId: randomUUID(),
    sequence,
    senderId,
    deletedAt,
    sender: null,
    revision: sequence,
    body: id,
    mediaIds: [],
    reactions: [],
    replyTo: null,
    createdAt: new Date().toISOString(),
  });
  const messages = [
    message("read", 1),
    message("reply", 2, "peer"),
    message("unread", 3),
    message("deleted", 4, "me", "2026-10-15"),
  ];
  expect([...messageReceipts(messages, "me", 2, true)]).toEqual([
    ["unread", "Sent"],
    ["read", "Seen"],
  ]);
  expect([...messageReceipts(messages, "me", 4, true)]).toEqual([
    ["unread", "Seen"],
  ]);
  expect([...messageReceipts(messages, "me", 0, true)]).toEqual([
    ["unread", "Sent"],
  ]);
  expect([...messageReceipts(messages, "me", 4, false)]).toEqual([
    ["unread", "Sent"],
  ]);
});

test("messages group into runs by sender, with dividers after long pauses and at midnight", () => {
  const at = (iso: string, senderId: string | null = "a") => ({
    senderId,
    createdAt: iso,
  });
  const placements = threadPlacements(
    [
      at("2026-10-14T20:00:00Z"),
      at("2026-10-14T20:01:00Z"),
      at("2026-10-14T20:02:00Z", "b"),
      at("2026-10-14T20:09:00Z", "b"), // more than five minutes later
      at("2026-10-14T21:30:00Z", "b"), // more than an hour later
      at("2026-10-14T21:31:00Z", "b"),
      at("2026-10-15T06:59:00Z", "b"),
      at("2026-10-15T07:00:00Z", "b"), // one minute later, but midnight in Tucson
    ],
    "America/Phoenix",
  );
  expect(placements).toEqual([
    { divider: true, first: true, last: false },
    { divider: false, first: false, last: true },
    { divider: false, first: true, last: true },
    { divider: false, first: true, last: true },
    { divider: true, first: true, last: false },
    { divider: false, first: false, last: true },
    { divider: true, first: true, last: true },
    { divider: true, first: true, last: true },
  ]);
  expect(threadPlacements([], "America/Phoenix")).toEqual([]);
});

test("only short runs of emoji count as emoji-only messages", () => {
  for (const body of ["🔥", " 😂😂 ", "👍🏽", "❤️", "👨‍👩‍👧", "🔥 🔥 🔥"])
    expect(isEmojiOnly(body)).toBe(true);
  for (const body of ["", "ok 👍", "1", "#", "🔥🔥🔥🔥", "yep 🔥"])
    expect(isEmojiOnly(body)).toBe(false);
});
