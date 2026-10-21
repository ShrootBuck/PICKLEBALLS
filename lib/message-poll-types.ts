import { z } from "zod";
import type { DirectPerson } from "@/lib/direct-message-types";

export const messagePollSchema = z.object({
  question: z.string().trim().min(1).max(280),
  options: z
    .array(z.string().trim().min(1).max(100))
    .min(2)
    .max(10)
    .refine(
      (options) =>
        new Set(options.map((option) => option.toLowerCase())).size ===
        options.length,
      "Give each option a different name.",
    ),
  multiple: z.boolean().default(false),
});
export const pollMessageSchema = z.object({
  clientId: z.string().uuid(),
  poll: messagePollSchema,
});
export const pollVoteSchema = z.object({
  optionIds: z
    .array(z.string().min(1).max(64))
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length),
});
export type MessagePollInput = z.infer<typeof messagePollSchema>;
export type MessagePoll = {
  question: string;
  multiple: boolean;
  closedAt: string | null;
  options: { id: string; label: string; voters: DirectPerson[] }[];
};

// Older tabs and notification readers still get a meaningful text message.
export function pollMessageBody(poll: MessagePollInput) {
  return `Poll: ${poll.question}\n${poll.options.map((option, index) => `${index + 1}. ${option}`).join("\n")}`;
}
