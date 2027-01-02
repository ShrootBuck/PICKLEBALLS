import { z } from "zod";
import { realtimeEventSchema } from "@/lib/realtime-types";

export const realtimeCommandSchema = z.object({
  type: z.literal("presence"),
  status: z.enum(["online", "idle"]),
});
export type RealtimeCommand = z.infer<typeof realtimeCommandSchema>;
export const realtimeFrameSchema = realtimeEventSchema;
export type RealtimeFrame = z.infer<typeof realtimeFrameSchema>;
