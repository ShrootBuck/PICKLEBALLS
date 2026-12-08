import { z } from "zod";
import { moodCheckInSchema } from "@/lib/mood";
import {
  postReviewSchema,
  proofReviewSchema,
  socialReplySchema,
} from "@/lib/schemas";

export const mediaPostSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("check-in"), input: moodCheckInSchema }),
  z.object({ kind: z.literal("reply"), input: socialReplySchema }),
  z.object({
    kind: z.literal("proof-review"),
    input: proofReviewSchema.extend({ proofId: z.string().min(1).max(100) }),
  }),
  z.object({ kind: z.literal("post-review"), input: postReviewSchema }),
]);

export type MediaPost = z.input<typeof mediaPostSchema>;
