export const moderationKinds = [
  "proof",
  "check-in",
  "streak",
  "screen-time",
  "reply",
  "review",
] as const;
export type ModerationKind = (typeof moderationKinds)[number];
export const reportReasons = [
  "Harassment or threats",
  "Hate or discrimination",
  "Sexual or violent content",
  "Privacy violation",
  "Spam or other abuse",
] as const;

export function safetyHref(kind: string, id: string) {
  return `/safety?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`;
}

export type SafetyState = {
  blocked: { id: string; name: string }[];
  canModerate: boolean;
  queue: {
    id: string;
    circle: string;
    author: string;
    kind: string;
    reason: string;
    createdAt: string;
    text: string;
    mediaIds: string[];
  }[];
};
