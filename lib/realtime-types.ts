import { z } from "zod";
import { realtimeResources } from "@/lib/realtime-resources";

const id = z.string().min(1).max(200);
export const realtimeEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("refresh"),
    circleId: id.optional(),
    // A future server may introduce another resource. Older clients perform a
    // full catch-up instead of dropping an otherwise valid event.
    resources: z.array(z.enum(realtimeResources)).optional().catch(undefined),
  }),
  z.object({ type: z.literal("messages"), conversationId: id.optional() }),
  z.object({ type: z.literal("support"), threadId: id.optional() }),
  z.object({ type: z.literal("banners") }),
  z.object({
    type: z.literal("presence"),
    onlineUserIds: z.array(id),
    idleUserIds: z.array(id),
  }),
  z.object({
    type: z.literal("typing"),
    conversationId: id,
    userId: id,
    clientId: z.string().uuid(),
    active: z.boolean(),
    expiresAt: z.number().finite(),
  }),
  z.object({ type: z.literal("media") }),
  z.object({ type: z.literal("session") }),
  z.object({
    type: z.literal("ready"),
    release: z.string().nullable().optional(),
    presence: z.boolean().optional(),
  }),
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("reconnect") }),
  z.object({ type: z.literal("signed-out") }),
]);
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;
export const realtimeEnvelopeSchema = z.union([
  z.object({
    scope: z.enum(["user", "circle"]),
    id,
    event: realtimeEventSchema,
  }),
  // Only this public invalidation can be broadcast across all users.
  z.object({
    scope: z.literal("global"),
    id: z.literal("banners"),
    event: z.object({ type: z.literal("banners") }),
  }),
]);
export type RealtimeEnvelope = z.infer<typeof realtimeEnvelopeSchema>;
export const realtimeChannel = "pickleballs_realtime";
export const typingLifetimeMs = 6000;
