import type { ThreadReply } from "@/components/squad/social-reply-thread";
import { type LikeRow, likeSummary } from "@/lib/like-summary";

export type ReplyRow = LikeRow & {
  reviewDecision?: "APPROVED" | "CHALLENGED" | null;
  mediaIds?: string[];
  id: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
  author: {
    id: string;
    name: string;
    image: string | null;
    initials: string;
  };
};

export function toThreadReply(reply: ReplyRow): ThreadReply {
  return {
    ...likeSummary(reply),
    id: reply.id,
    reviewDecision: reply.reviewDecision,
    mediaIds: reply.mediaIds,
    body: reply.body,
    createdAt: reply.createdAt.toISOString(),
    updatedAt: reply.updatedAt.toISOString(),
    author: reply.author,
  };
}

const TASK_STATUS_LABELS: Record<string, string> = {
  CANCELLED: "Cancelled",
  OPEN: "Open",
  AWAITING_REVIEW: "In review",
  VERIFIED: "Verified",
  MISSED: "Missed",
  RENEGOTIATED: "Renegotiated",
};

export function taskStatusLabel(status: string) {
  return (
    TASK_STATUS_LABELS[status] ?? status.toLowerCase().replaceAll("_", " ")
  );
}

export function taskStatusVariant(status: string) {
  if (status === "VERIFIED") return "success" as const;
  if (status === "MISSED") return "destructive" as const;
  if (status === "AWAITING_REVIEW") return "secondary" as const;
  return "outline" as const;
}
