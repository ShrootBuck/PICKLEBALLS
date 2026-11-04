import { expect, test } from "bun:test";
import { mentionToken } from "@/lib/mentions";
import { mentionsZed, zedMentionPerson, zedReplyStatus } from "@/lib/zed";
import {
  rollingZedContext,
  type ZedClock,
  zedContextCharacters,
  zedHistoryPage,
  zedTranscript,
} from "@/lib/zed-context";

const clock: ZedClock = {
  requestId: "message-100",
  requestedAt: new Date("2026-11-04T02:36:00Z"),
  now: new Date("2026-11-04T02:37:00Z"),
  timeZone: "America/Phoenix",
};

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
    sequence: 100 - i,
    body: "hello",
    senderId: "member",
    sender: { name: "Member" },
    createdAt: new Date(clock.requestedAt.getTime() - i * 86_400_000),
    mediaIds: [],
    replyToId: null,
    replyTo: null,
    reactions: [],
    poll: null,
  }));
  const page = JSON.parse(rollingZedContext(rows, clock));
  const recent = page.messages;
  expect(recent).toHaveLength(80);
  expect(recent[0].id).toBe("message-21");
  expect(recent.at(-1).id).toBe("message-100");
  expect(page.hasMore).toBe(true);
  expect(page.oldestMessageId).toBe("message-21");
  expect(page.requestLocalTime).toContain("Nov 3, 2026");
  expect(page.requestLocalTime).toContain("7:36:00 PM");
  expect(page.responseDelay).toBe("1 minute");
  expect(recent.at(-2).relativeToRequest).toBe("1 day before the request");
  expect(recent.at(-1).gapSincePreviousMessage).toBe("1 day");
  expect(recent[0].gapSincePreviousMessage).toBeNull();
  const transcript = zedTranscript(rows.slice(0, 2), clock);
  expect(transcript).toContain("Time since previous message: 1 day.");
  expect(transcript).toContain("CURRENT REQUEST message-100");
  expect(transcript).toContain('"Member" at Tue, Nov 3, 2026');
  const long = rollingZedContext(
    rows.map((row) => ({ ...row, body: "x".repeat(4000) })),
    clock,
  );
  expect(long.length).toBeLessThanOrEqual(zedContextCharacters);
  expect(JSON.parse(long).messages.at(-1).id).toBe("message-100");
  expect(JSON.parse(long).messages.length).toBeLessThan(80);
  const escaped = rollingZedContext(
    [{ ...rows[0], body: "\u0001".repeat(4000) }],
    clock,
  );
  expect(escaped.length).toBeLessThanOrEqual(zedContextCharacters);
  expect(JSON.parse(escaped).messages[0].id).toBe("message-100");
  const matches = zedHistoryPage(rows.slice(0, 2), clock, {
    contiguous: false,
  });
  expect(
    matches.messages.every((row) => row.gapSincePreviousMessage === null),
  ).toBe(true);
  const quote = { ...rows[1], body: "Who wants to play?" };
  const quoted = zedHistoryPage(
    [{ ...rows[0], replyToId: quote.id, replyTo: quote }],
    clock,
  );
  expect(quoted.messages[0].replyTo?.text).toBe("Who wants to play?");
  expect(quoted.messages[0].replyTo?.relativeToRequest).toBe(
    "1 day before the request",
  );
  const pathological = zedHistoryPage(
    [
      {
        ...rows[0],
        body: "\u0001".repeat(4000),
        reactions: Array.from({ length: 31 }, () => ({
          emoji: "❤️",
          user: { name: "\u0001".repeat(100) },
        })),
        replyTo: { ...quote, body: "\u0001".repeat(4000) },
      },
    ],
    clock,
    { budget: 24_000 },
  );
  expect(JSON.stringify(pathological).length).toBeLessThanOrEqual(24_000);
  expect(pathological.messages[0].id).toBe("message-100");
});

test("time context keeps the UTC offset across daylight saving changes", () => {
  const row = {
    id: "dst",
    sequence: 1,
    body: "Earlier",
    senderId: "member",
    sender: { name: "Member" },
    createdAt: new Date("2026-11-01T08:30:00Z"),
    mediaIds: [],
    replyToId: null,
    replyTo: null,
    reactions: [],
    poll: null,
  };
  const page = zedHistoryPage([row], {
    ...clock,
    timeZone: "America/Los_Angeles",
    requestedAt: new Date("2026-11-01T09:30:00Z"),
  });
  expect(page.messages[0].localTime).toContain("PDT");
  expect(page.requestLocalTime).toContain("PST");
  expect(page.messages[0].relativeToRequest).toBe("1 hour before the request");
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
