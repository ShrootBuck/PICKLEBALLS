export type SocialAuthor = {
  id: string;
  name: string;
  image: string | null;
  initials: string;
};

export type PostKind = "proof" | "check-in" | "screen-time" | "streak";
export type LikeTarget =
  | "PROOF"
  | "CHECK_IN_UPDATE"
  | "STREAK_EVENT"
  | "SCREEN_TIME";
export type ProofStatus = "PENDING" | "APPROVED" | "CHALLENGED";
export type TaskStatus =
  | "OPEN"
  | "AWAITING_REVIEW"
  | "VERIFIED"
  | "MISSED"
  | "RENEGOTIATED"
  | "CANCELLED";

export type PostApprovalProgress = {
  reviewStatus: ProofStatus;
  autoApprovedAt?: string | null;
  canReview: boolean;
  requiredApprovals: number;
  approvalCount: number;
  approvalRevision: number;
};

type PostBase = {
  id: string;
  circleId: string;
  createdAt: string;
  author: SocialAuthor;
  body: string | null;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
};

export type ProofPost = PostBase & {
  kind: "proof";
  title: string;
  commitmentId: string;
  previousAttemptId?: string | null;
  replacementId?: string | null;
  mediaIds: string[];
  reviewStatus: ProofStatus;
  autoApprovedAt?: string | null;
  canReview: boolean;
  expired: boolean;
  requiredApprovals: number;
  approvalCount: number;
  verifiedBy: string | null;
};

export type CheckInPost = PostBase &
  PostApprovalProgress & {
    kind: "check-in";
    mediaIds: string[];
    signal: string;
    valence?: number | null;
    feelings?: string[];
    impacts?: string[];
    prompt?: string | null;
    day: string;
    checkInId: string;
    legacyCommentCount: number;
  };

export type StreakPost = PostBase &
  PostApprovalProgress & {
    kind: "streak";
    event: "STARTED" | "MILESTONE" | "RETIRED";
    streakId: string;
    streakTitle: string;
    streakKind: "QUIT" | "BUILD";
    unitLabel: string | null;
    // The milestone reached, or the final count when retired.
    count: number;
    costCents: number | null;
    units: number | null;
  };

export type ScreenTimePost = PostBase &
  PostApprovalProgress & {
    kind: "screen-time";
    mediaId: string;
    weekStart: string;
    dailyAverageMinutes: number;
  };
export type InteractivePost =
  | ProofPost
  | CheckInPost
  | StreakPost
  | ScreenTimePost;
export type FeedPost = InteractivePost;
export type FeedPage = { items: FeedPost[]; nextCursor: string | null };

export type SocialTask = {
  id: string;
  title: string;
  day: string;
  dueAt: string;
  proofSubmittedAt?: string | null;
  status: TaskStatus;
  proof: { id: string; reviewStatus: ProofStatus } | null;
  // Set when a repeating task created this one. Weekdays use 0 for Sunday.
  repeat?: { id: string; weekdays: number[] } | null;
};

export type SocialRecurringTask = {
  id: string;
  title: string;
  weekdays: number[];
  paused: boolean;
};

export type SocialMember = SocialAuthor & {
  role: "OWNER" | "MEMBER";
  joinedAt: string;
  tasks: SocialTask[];
  signal: string | null;
  note: string | null;
  valence: number | null;
};

export function postKey(post: Pick<FeedPost, "kind" | "id">) {
  return `${post.kind}:${post.id}`;
}
