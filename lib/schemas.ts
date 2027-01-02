import { z } from "zod";
import { mediaIdsSchema } from "@/lib/media-policy";
import { isPushEndpoint } from "@/lib/push-endpoint";

export const commitmentInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  circleId: z.string().trim().min(1).max(100).optional(),
});

export const createCommitmentInputSchema = commitmentInputSchema.extend({
  dueDay: z.iso.date().optional(),
});

export const replyTargetTypes = z.enum(["POST", "COMMITMENT"]);

export const socialReplySchema = z
  .object({
    targetType: replyTargetTypes,
    targetId: z.string().trim().min(1).max(100),
    body: z.string().trim().max(500),
    mediaIds: mediaIdsSchema.default([]),
  })
  .refine(
    (v) => v.body.length > 0 || v.mediaIds.length > 0,
    "Write a reply or attach media.",
  );

export const replyEditSchema = z.object({
  body: z.string().trim().min(1).max(500),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().trim().min(1).max(2000).url().refine(isPushEndpoint),
  keys: z.object({
    p256dh: z.string().trim().min(1).max(500),
    auth: z.string().trim().min(1).max(500),
  }),
  userAgent: z.string().trim().max(500).optional(),
});

const reminderHour = z.number().int().min(0).max(23);
export const notificationPreferencesSchema = z.object({
  proofsSubmitted: z.boolean(),
  streakReminders: z.boolean(),
  streakWarnings: z.boolean(),
  streakMorningHour: reminderHour,
  streakEveningHour: reminderHour,
});
// One verdict on the current revision of any post. The note becomes a comment.
export const postReviewSchema = z.object({
  id: z.string().min(1).max(100),
  revision: z.number().int().nonnegative(),
  mediaIds: mediaIdsSchema.default([]),
  decision: z.enum(["APPROVED", "CHALLENGED"]),
  note: z.string().trim().min(1).max(500),
});
