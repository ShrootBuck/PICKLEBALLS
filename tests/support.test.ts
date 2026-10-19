import { expect, test } from "bun:test";
import { reconcileSupportHistory } from "@/lib/support-history";
import {
  type SupportThread,
  supportContextSchema,
  supportCreateSchema,
  supportListSchema,
  supportMessageSchema,
  supportPagePath,
} from "@/lib/support-types";

test("realtime history preserves loaded pages and leaves no hidden gap after a long absence", () => {
  const page = (
    first: number,
    last: number,
    hasEarlier: boolean,
  ): SupportThread => ({
    id: "thread",
    subject: "A conversation",
    category: "QUESTION",
    status: "OPEN",
    priority: false,
    needsReply: false,
    unread: false,
    createdAt: "",
    lastMessageAt: "",
    user: { id: "user", name: "User", image: null, initials: "U" },
    preview: "",
    context: null,
    release: null,
    sequence: last,
    hasEarlier,
    messages: Array.from({ length: last - first + 1 }, (_, index) => ({
      id: String(first + index),
      sequence: first + index,
      clientId: String(first + index),
      body: `Message ${first + index}`,
      staff: false,
      internal: false,
      system: false,
      createdAt: "",
      author: null,
      attachments: [],
    })),
  });
  const loaded = page(1, 60, false);
  const next = reconcileSupportHistory(loaded, page(12, 61, true));
  expect(next.messages).toHaveLength(61);
  expect(next.hasEarlier).toBe(false);
  expect(reconcileSupportHistory(next, loaded)).toBe(next);
  const caughtUp = reconcileSupportHistory(next, page(100, 149, true));
  expect(caughtUp.messages[0].sequence).toBe(100);
  expect(caughtUp.hasEarlier).toBe(true);
  // The next history request now starts at 100 and retrieves the missing 62-99.
  expect(caughtUp.messages.some((message) => message.sequence === 61)).toBe(
    false,
  );
});

test("diagnostics only keep approved fields and remove URL secrets", () => {
  expect(
    supportContextSchema.parse({
      page: "/timeblock?invite=secret#private",
      browser: "Safari",
      screen: "1440 x 900",
      pixelRatio: 2,
      language: "en-US",
      timeZone: "America/Phoenix",
      displayMode: "Installed app",
      reducedMotion: "Reduce",
      cookies: "secret",
      messages: ["private"],
    }),
  ).toEqual({
    page: "/timeblock",
    browser: "Safari",
    screen: "1440 x 900",
    pixelRatio: 2,
    language: "en-US",
    timeZone: "America/Phoenix",
    displayMode: "Installed app",
    reducedMotion: "Reduce",
  });
  for (const invalid of [
    { pixelRatio: -1 },
    { pixelRatio: Infinity },
    { screen: "arbitrary text" },
    { displayMode: "unknown" },
    { language: "x".repeat(101) },
  ])
    expect(supportContextSchema.safeParse(invalid).success).toBe(false);
  expect(supportPagePath("/join/secret-invite?from=friend")).toBe(
    "/join/[invite]",
  );
  for (const path of [
    "https://evil.example/",
    "//evil.example/",
    "/\\evil.example/",
  ])
    expect(supportPagePath(path)).toBe("");
  expect(supportContextSchema.safeParse({ errorId: "<script>" }).success).toBe(
    false,
  );
});
test("submissions are bounded, require real content, and limit screenshots", () => {
  const value = {
    clientId: crypto.randomUUID(),
    subject: " Bug ",
    body: " Details ",
    category: "BUG",
  };
  expect(supportCreateSchema.parse(value).subject).toBe("Bug");
  expect(supportCreateSchema.safeParse({ ...value, body: "   " }).success).toBe(
    false,
  );
  expect(
    supportCreateSchema.safeParse({
      ...value,
      attachmentIds: ["1", "2", "3", "4"],
    }).success,
  ).toBe(false);
  expect(
    supportMessageSchema.safeParse({ clientId: value.clientId, body: " " })
      .success,
  ).toBe(false);
  expect(
    supportMessageSchema.safeParse({
      clientId: value.clientId,
      body: "",
      attachmentIds: ["screenshot"],
    }).success,
  ).toBe(true);
  expect(supportListSchema.safeParse({ page: -1 }).success).toBe(false);
  expect(supportListSchema.safeParse({ q: "x".repeat(161) }).success).toBe(
    false,
  );
});
