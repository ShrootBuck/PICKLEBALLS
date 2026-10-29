import type { ActivityKind } from "@/generated/prisma/enums";

// Apply the same policy to creation, inbox queries, and unread counts. Legacy
// activity notices stay in storage but no longer appear in the inbox.
export const inboxKinds: ActivityKind[] = [
  "REPLY_POSTED",
  "MENTIONED",
  "PROOF_SUBMITTED",
  "PROOF_APPROVED",
  "PROOF_CHALLENGED",
  "BUCKET_ITEM_PROPOSED",
  "BUCKET_ITEM_APPROVED",
  "BUCKET_ITEM_COMPLETION_REQUESTED",
  "BUCKET_ITEM_COMPLETED",
  "STREAK_NUDGE",
  "STREAK_REMINDER",
];

// The bell inbox only shows the last 24 hours; nothing older is offered.
export const notificationInboxWindowMs = 24 * 60 * 60 * 1000;

export function notificationInboxSince(now = Date.now()) {
  return new Date(now - notificationInboxWindowMs);
}

export type NotificationPrefs = {
  directMessages: boolean;
  groupMessages: boolean;
  // Retained in the preferences API for old tabs; PostHog now owns support notifications.
  supportReplies: boolean;
  proofsSubmitted: boolean;
  streakReminders: boolean;
  streakWarnings: boolean;
  // Hours in each circle's time zone, 0 to 23.
  streakMorningHour: number;
  streakEveningHour: number;
};

export const defaultNotificationPrefs: NotificationPrefs = {
  directMessages: true,
  groupMessages: true,
  supportReplies: true,
  proofsSubmitted: true,
  streakReminders: true,
  streakWarnings: true,
  streakMorningHour: 9,
  streakEveningHour: 23,
};

export function shouldCreateNotification(kind: ActivityKind) {
  return inboxKinds.includes(kind);
}

export function shouldPushNotification(
  kind: ActivityKind,
  prefs: NotificationPrefs = defaultNotificationPrefs,
) {
  return (
    shouldCreateNotification(kind) &&
    (kind !== "PROOF_SUBMITTED" || prefs.proofsSubmitted) &&
    (kind !== "STREAK_REMINDER" ||
      prefs.streakReminders ||
      prefs.streakWarnings)
  );
}
