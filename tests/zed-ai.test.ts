import { afterAll, expect, mock, test } from "bun:test";
import { tool } from "ai";
import { z } from "zod";

mock.module("server-only", () => ({}));
const runs: Record<string, unknown>[] = [];
mock.module("@/lib/prisma", () => ({
  getPrisma: () => ({
    aIRun: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        runs.push(data);
      },
    },
  }),
}));
mock.module("@/lib/rate-limit", () => ({ limitAction: async () => {} }));
const { generateZedReply } = await import("@/lib/ai");
const originalFetch = globalThis.fetch;
const oldKey = process.env.OPENROUTER_API_KEY;
afterAll(() => {
  globalThis.fetch = originalFetch;
  if (oldKey === undefined) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = oldKey;
});

test("Zed uses tool results and reserves a final answer step, with cumulative usage", async () => {
  process.env.OPENROUTER_API_KEY = "test-only";
  const requests: Record<string, unknown>[] = [];
  let lookups = 0;
  globalThis.fetch = (async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    requests.push(request);
    const final = request.tool_choice === "none";
    return Response.json({
      id: `test-${requests.length}`,
      choices: [
        {
          index: 0,
          finish_reason: final ? "stop" : "tool_calls",
          message: final
            ? {
                role: "assistant",
                content: "That was two days ago, not five minutes.",
              }
            : {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: `lookup-${requests.length}`,
                    type: "function",
                    function: { name: "read_chat_history", arguments: "{}" },
                  },
                ],
              },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
  }) as typeof fetch;
  const result = await generateZedReply(
    "user",
    "circle",
    "The newest message asks about an earlier unanswered invitation.",
    {
      read_chat_history: tool({
        inputSchema: z.object({}),
        execute: async () => {
          lookups++;
          return {
            text: "Invitation",
            relativeToRequest: "2 days before the request",
          };
        },
      }),
    },
  );
  expect(lookups).toBe(3);
  expect(requests).toHaveLength(4);
  expect(
    requests.every((request) => request.response_format === undefined),
  ).toBe(true);
  expect(JSON.stringify(requests.at(-1)?.messages)).toContain(
    "2 days before the request",
  );
  expect(result.reply).toBe("That was two days ago, not five minutes.");
  expect(runs.at(-1)?.inputTokens).toBe(40);
  expect(runs.at(-1)?.outputTokens).toBe(20);
  expect(runs.at(-1)?.status).toBe("SUCCEEDED");
});
