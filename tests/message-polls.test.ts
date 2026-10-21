import { expect, test } from "bun:test";
import { MessageOutbox, type OutgoingMessage } from "@/lib/message-outbox";
import {
  messagePollSchema,
  pollMessageBody,
  pollVoteSchema,
} from "@/lib/message-poll-types";

test("polls trim text, default to one answer, and reject empty, duplicate, oversized or excess choices", () => {
  const valid = { question: " When? ", options: [" Friday ", "Saturday"] };
  expect(messagePollSchema.parse(valid)).toEqual({
    question: "When?",
    options: ["Friday", "Saturday"],
    multiple: false,
  });
  for (const input of [
    { ...valid, question: " " },
    { ...valid, question: "a".repeat(281) },
    { ...valid, options: ["a"] },
    { ...valid, options: ["a", " "] },
    { ...valid, options: ["Friday", " friday "] },
    { ...valid, options: ["a", "b".repeat(101)] },
    {
      ...valid,
      options: Array.from({ length: 11 }, (_, index) => String(index)),
    },
  ])
    expect(messagePollSchema.safeParse(input).success).toBe(false);
  expect(
    messagePollSchema.safeParse({
      question: "a".repeat(280),
      options: Array.from({ length: 10 }, (_, index) =>
        String(index).repeat(100),
      ),
      multiple: true,
    }).success,
  ).toBe(true);
  expect(pollVoteSchema.safeParse({ optionIds: ["a", "a"] }).success).toBe(
    false,
  );
  expect(pollVoteSchema.safeParse({ optionIds: [] }).success).toBe(true);
});

test("a failed poll preserves its payload and id on retry without consuming the message draft", async () => {
  const calls: OutgoingMessage[] = [];
  const store = new MessageOutbox(
    async (item) => {
      calls.push(item);
      throw new Error("Offline");
    },
    () => {},
    () => {},
  );
  const poll = messagePollSchema.parse({
    question: "When?",
    options: ["Friday", "Saturday"],
  });
  expect(store.enqueuePoll("chat", poll)).toBeUndefined();
  store.restore();
  store.start();
  store.setDraft("chat", {
    body: "Keep my message",
    files: [],
    replyToId: "original",
  });
  const clientId = store.enqueuePoll("chat", poll);
  await Bun.sleep(0);
  expect(store.getSnapshot().drafts.chat.body).toBe("Keep my message");
  expect(store.getSnapshot().outbox[0].state).toBe("failed");
  expect(calls[0].replyToId).toBeUndefined();
  expect(calls[0].body).toBe(pollMessageBody(poll));
  if (!clientId) throw new Error("Poll was not queued");
  store.retry(clientId);
  await Bun.sleep(0);
  expect(calls).toHaveLength(2);
  expect(calls[1].clientId).toBe(clientId);
  expect(calls[1].poll).toEqual(poll);
  store.stop();
});
