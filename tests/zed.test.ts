import { expect, test } from "bun:test";
import { mentionToken } from "@/lib/mentions";
import { mentionsZed, zedMentionPerson, zedReplyStatus } from "@/lib/zed";
import { rollingZedContext, zedContextCharacters } from "@/lib/zed-context";

test("Zed responds only to explicit mentions, not names, emails, code or other users", () => {
  for (const body of [
    "Hi @Zed!",
    "@zed",
    "what do you think (@ZED)?",
    mentionToken(zedMentionPerson("group")),
  ])
    expect(mentionsZed(body, "group")).toBe(true);
  for (const body of [
    "Zed said hello",
    "hi@zed.com",
    "@Zedrick",
    "@zed-bot",
    "@zed_1",
    "`@Zed`",
    "```\n@Zed\n```",
    "~~~\n@Zed\n~~~",
    "```\n@Zed",
    "\\@Zed",
    "[visit @Zed](https://example.com)",
    mentionToken({ id: "human", name: "Zed", circleId: "group" }),
    mentionToken(zedMentionPerson("another-group")),
  ])
    expect(mentionsZed(body, "group")).toBe(false);
});

test("rolling context keeps the newest bounded window in chronological order", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({
    id: `message-${100 - i}`,
    body: "hello",
    senderId: "member",
    sender: { name: "Member" },
    createdAt: new Date(),
    mediaIds: [],
    replyToId: null,
  }));
  const recent = JSON.parse(rollingZedContext(rows));
  expect(recent).toHaveLength(40);
  expect(recent[0].id).toBe("message-61");
  expect(recent.at(-1).id).toBe("message-100");
  const long = rollingZedContext(
    rows.map((row) => ({ ...row, body: "x".repeat(4000) })),
  );
  expect(long.length).toBeLessThanOrEqual(zedContextCharacters);
  expect(JSON.parse(long).at(-1).id).toBe("message-100");
  expect(JSON.parse(long).length).toBeLessThan(40);
  const escaped = rollingZedContext([
    { ...rows[0], body: "\u0001".repeat(4000) },
  ]);
  expect(escaped.length).toBeLessThanOrEqual(zedContextCharacters);
  expect(JSON.parse(escaped)[0].id).toBe("message-100");
});

test("status is optional for old responses and failures don't look like replies", () => {
  expect(zedReplyStatus(undefined)).toBeNull();
  expect(zedReplyStatus({ status: "SUCCEEDED", errorCode: null })).toBeNull();
  expect(zedReplyStatus({ status: "RUNNING", errorCode: null })).toBe(
    "Zed is thinking...",
  );
  expect(
    zedReplyStatus({ status: "FAILED", errorCode: "AI_RATE_LIMIT" }),
  ).toContain("hourly limit");
});
