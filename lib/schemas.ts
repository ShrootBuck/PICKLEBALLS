import { z } from "zod";
import { mediaIdsSchema } from "@/lib/media-policy";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { timeZoneSchema } from "@/lib/time-zone-schema";

export const commitmentInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  circleId: z.string().trim().min(1).max(100).optional(),
});

export const createCommitmentInputSchema = commitmentInputSchema.extend({
  dueDay: z.iso.date().optional(),
});

// Comments belong to a post, a task, or a bucket list idea.
export const replyTargetTypes = z.enum(["POST", "COMMITMENT", "BUCKET_ITEM"]);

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

export const bucketItemInputSchema = z.object({
  circleId: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(100),
  details: z.string().trim().max(500).optional().default(""),
});

export const bucketVoteSchema = z.object({
  stage: z.enum(["PROPOSAL", "RSVP", "COMPLETION"]),
  planVersion: z.number().int().min(0),
  inFavor: z.boolean(),
});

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
  directMessages: z.boolean(),
  groupMessages: z.boolean(),
  supportReplies: z.boolean().default(true),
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

export const bucketPlanSchema = z.object({
  timeZone: timeZoneSchema.optional(),
  scheduledFor: z.string().datetime(),
  minimumParticipants: z.number().int().min(1).max(1000),
  everyoneRequired: z.boolean(),
  planVersion: z.number().int().min(0),
});

export const bucketCompletionSchema = z.object({
  planVersion: z.number().int().min(0),
  participantIds: z.array(z.string().min(1).max(100)).min(1).max(1000),
});
