"use client";

import {
  Check,
  ChevronDown,
  Flag,
  Heart,
  MessageCircle,
  MessageSquareWarning,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { MediaGallery } from "@/components/media/media-gallery";
import { MediaPicker } from "@/components/media/media-picker";
import { handoffVideoPost } from "@/components/media/pending-media-posts";
import {
  UploadStatus,
  useUploadStatus,
} from "@/components/media/upload-status";
import { MentionTextarea } from "@/components/mentions/mention-textarea";
import { CommentMarkdown } from "@/components/social/comment-markdown";
import { LikedBy } from "@/components/social/liked-by";
import { useTimeZone } from "@/components/time-zone-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { appFetch } from "@/lib/app-refresh";
import { mediaMimeType } from "@/lib/media-policy";
import { uploadMedia } from "@/lib/media-upload";
import { safetyHref } from "@/lib/moderation-types";
import type { InteractivePost } from "@/lib/social-types";
import { formatReplyTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export type ThreadReply = {
  reviewDecision?: "APPROVED" | "CHALLENGED" | null;
  likeCount?: number;
  likedByMe?: boolean;
  verdict?: "APPROVED" | "CHALLENGED";
  replyContext?: string;
  mediaIds?: string[];
  id: string;
  body: string;
  createdAt: string;
  updatedAt?: string;
  author: {
    id: string;
    name: string;
    image: string | null;
    initials: string;
  };
};

type ReplyTargetType =
  | "COMMITMENT"
  | "CHECK_IN"
  | "CHECK_IN_UPDATE"
  | "PROOF"
  | "REVIEW"
  | "BUCKET_ITEM"
  | "STREAK_EVENT"
  | "SCREEN_TIME";

type SocialReply = ThreadReply;

export type ThreadReview =
  | { kind: "proof"; id: string }
  | {
      kind: "check-in" | "screen-time" | "streak";
      id: string;
      approvalRevision: number;
    };

export type ThreadReviewResult = Pick<
  InteractivePost,
  "canReview" | "reviewStatus" | "approvalCount" | "requiredApprovals"
>;

function chronological(replies: SocialReply[]) {
  return [...replies].sort(
    (a, b) =>
      a.createdAt.localeCompare(b.createdAt) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

const EDIT_WINDOW_MS = 10 * 60 * 1000;

function withinEditWindow(createdAt: string) {
  return Date.now() - new Date(createdAt).getTime() <= EDIT_WINDOW_MS;
}

function ReplyItem({
  reply,
  mine,
  onEdited,
  onDeleted,
  onLiked,
}: {
  reply: SocialReply;
  mine: boolean;
  onEdited: (reply: SocialReply) => void;
  onDeleted: (id: string) => void;
  onLiked: (state: { likeCount: number; likedByMe: boolean }) => void;
}) {
  const timeZone = useTimeZone();
  const decision = reply.verdict ?? reply.reviewDecision;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(reply.body);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = !reply.verdict && mine && withinEditWindow(reply.createdAt);
  const edited = reply.updatedAt != null && reply.updatedAt !== reply.createdAt;

  const [likePending, setLikePending] = useState(false);
  const likeLock = useRef(false);
  const [optimisticLike, setOptimisticLike] = useState<{
    likeCount: number;
    likedByMe: boolean;
  } | null>(null);
  const liked = optimisticLike?.likedByMe ?? reply.likedByMe ?? false;
  const likeCount = optimisticLike?.likeCount ?? reply.likeCount ?? 0;

  async function toggleLike() {
    if (likeLock.current) return;
    likeLock.current = true;
    setLikePending(true);
    setError(null);
    const next = !liked;
    setOptimisticLike({
      likedByMe: next,
      likeCount: Math.max(0, likeCount + (next ? 1 : -1)),
    });
    try {
      const response = await appFetch("/api/likes", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          targetType: reply.verdict ? "REVIEW" : "REPLY",
          targetId: reply.id,
          liked: next,
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error ?? "Could not save your like. Try again.");
      onLiked(result);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not save your like. Try again.",
      );
    } finally {
      setOptimisticLike(null);
      setLikePending(false);
      likeLock.current = false;
    }
  }

  async function saveEdit() {
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    if (trimmed === reply.body) {
      setEditing(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await appFetch(`/api/replies/${reply.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: trimmed }),
      });
      const result = (await response.json()) as {
        reply?: SocialReply;
        error?: string;
      };
      if (!response.ok || !result.reply) {
        setError(result.error ?? "Edit flopped. Try again.");
        return;
      }
      onEdited(result.reply);
      setEditing(false);
    } catch {
      setError("Could not save. Check your wifi and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await appFetch(`/api/replies/${reply.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        setError(result.error ?? "Delete flopped. Try again.");
        return;
      }
      onDeleted(reply.id);
    } catch {
      setError("Could not delete. Check your wifi and try again.");
    } finally {
      setBusy(false);
      setConfirmingDelete(false);
    }
  }

  const deletable = !reply.verdict && mine;
  const reportable = !mine && reply.author.id !== "deleted";
  const kind = reply.verdict ? "review" : "comment";

  return (
    <div
      id={reply.verdict ? `verdict-${reply.id}` : `reply-${reply.id}`}
      className="reply-item flex scroll-mt-6 gap-3"
    >
      <Avatar className="size-7 shrink-0">
        <AvatarImage
          userId={reply.author.id}
          src={reply.author.image ?? undefined}
          alt=""
        />
        <AvatarFallback className="text-[11px]">
          {reply.author.initials}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-7 items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="break-words text-[13px] font-medium">
              {reply.author.name}
            </span>
            {decision && (
              <Badge
                variant={decision === "APPROVED" ? "success" : "destructive"}
              >
                {decision === "APPROVED" ? "Approved" : "Challenged"}
              </Badge>
            )}
            <time
              dateTime={reply.createdAt}
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
            >
              {formatReplyTime(reply.createdAt, timeZone)}
              {edited ? " · edited" : ""}
            </time>
          </div>
          {!editing && (editable || deletable || reportable) ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="reply-menu -my-2 text-muted-foreground"
                    aria-label={`Options for ${reply.author.name}'s ${kind}`}
                  />
                }
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuGroup>
                  {editable && (
                    <DropdownMenuItem
                      onClick={() => {
                        setDraft(reply.body);
                        setConfirmingDelete(false);
                        setEditing(true);
                      }}
                    >
                      <Pencil />
                      Edit
                    </DropdownMenuItem>
                  )}
                  {deletable && (
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setConfirmingDelete(true)}
                    >
                      <Trash2 />
                      Delete
                    </DropdownMenuItem>
                  )}
                  {reportable && (
                    <DropdownMenuItem
                      render={
                        <a
                          href={safetyHref(
                            reply.verdict ? "review" : "reply",
                            reply.id,
                          )}
                        />
                      }
                    >
                      <Flag />
                      Report or block
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {reply.replyContext && (
          <p className="mt-1 text-xs text-muted-foreground">
            {reply.replyContext}
          </p>
        )}
        {editing ? (
          <div className="mt-1.5 flex flex-col gap-1.5">
            <MentionTextarea
              aria-label="Edit reply"
              value={draft}
              onValueChange={setDraft}
              maxLength={500}
              rows={2}
              disabled={busy}
              className="min-h-11 resize-none bg-background py-2 text-sm"
            />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                className="h-7 min-h-0 text-xs"
                disabled={busy || draft.trim().length === 0}
                onClick={saveEdit}
              >
                {busy ? <Spinner data-icon="inline-start" /> : null}
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 min-h-0 text-xs"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setError(null);
                  setDraft(reply.body);
                }}
              >
                <X data-icon="inline-start" />
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <CommentMarkdown className="mt-0.5">{reply.body}</CommentMarkdown>
        )}
        {reply.mediaIds?.length ? (
          <div className="mt-2 overflow-hidden rounded-lg">
            <MediaGallery ids={reply.mediaIds} />
          </div>
        ) : null}
        {confirmingDelete && !editing ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Delete this comment?</span>
            <Button
              type="button"
              variant="destructive"
              size="xs"
              disabled={busy}
              onClick={remove}
            >
              {busy ? <Spinner data-icon="inline-start" /> : null}
              Delete
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => setConfirmingDelete(false)}
            >
              Cancel
            </Button>
          </div>
        ) : null}
        {!editing && (
          <div className="-ml-1.5 mt-1 flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="like-button text-muted-foreground"
              aria-label={`${liked ? "Unlike" : "Like"} comment by ${reply.author.name}`}
              aria-pressed={liked}
              disabled={likePending}
              onClick={toggleLike}
            >
              <Heart fill={liked ? "currentColor" : "none"} />
            </Button>
            <LikedBy
              targetType={reply.verdict ? "REVIEW" : "REPLY"}
              targetId={reply.id}
              count={likeCount}
              label={`${reply.author.name}'s ${kind}`}
              disabled={likePending}
              size="xs"
            />
          </div>
        )}
        {error && !editing ? (
          <p className="mt-1 text-xs text-destructive">{error}</p>
        ) : null}
      </div>
    </div>
  );
}

export function SocialReplyThread({
  targetType,
  targetId,
  initialReplies,
  initialVerdicts,
  initialHasMore,
  focusId,
  compact = false,
  currentUserId,
  defaultExpanded = false,
  scrollOnExpand = true,
  composerVisible = false,
  contextLabel,
  replyLabel = targetType === "PROOF" ? "Comment on proof" : "Reply",
  onReplyCountChange,
  onDiscussionChange,
  review: reviewProp,
  onReviewed,
  onPendingChange,
  contained = false,
}: {
  targetType: ReplyTargetType;
  targetId: string;
  initialReplies: SocialReply[];
  initialVerdicts?: SocialReply[];
  initialHasMore?: boolean;
  focusId?: string;
  compact?: boolean;
  currentUserId?: string;
  defaultExpanded?: boolean;
  scrollOnExpand?: boolean;
  composerVisible?: boolean;
  contextLabel: string;
  replyLabel?: string;
  onReplyCountChange?: (delta: number) => void;
  onDiscussionChange?: (discussion: {
    replies: SocialReply[];
    verdicts: SocialReply[];
    hasMore: boolean;
  }) => void;
  review?: ThreadReview;
  onReviewed?: (result: ThreadReviewResult) => void;
  onPendingChange?: (pending: boolean) => void;
  contained?: boolean;
}) {
  const generatedId = useId();
  const threadId = `reply-thread-${generatedId.replaceAll(":", "")}`;
  const inputId = `${threadId}-input`;
  const commenting =
    targetType === "PROOF" ||
    targetType === "CHECK_IN_UPDATE" ||
    targetType === "BUCKET_ITEM" ||
    targetType === "STREAK_EVENT" ||
    targetType === "SCREEN_TIME";
  const [replies, setReplies] = useState(() => chronological(initialReplies));
  const [hasMore, setHasMore] = useState(
    initialHasMore ?? initialReplies.length === 50,
  );
  const [verdicts, setVerdicts] = useState(initialVerdicts ?? []);
  useEffect(() => {
    if (initialVerdicts) setVerdicts(initialVerdicts);
  }, [initialVerdicts]);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  useEffect(() => {
    const fresh = chronological(initialReplies);
    setReplies((current) => {
      const oldest = fresh[0];
      const older =
        fresh.length === 50 && oldest
          ? current.filter(
              (row) =>
                row.createdAt < oldest.createdAt ||
                (row.createdAt === oldest.createdAt && row.id < oldest.id),
            )
          : [];
      return [...older, ...fresh];
    });
    if (fresh.length < 50) setHasMore(false);
  }, [initialReplies]);
  const latestDiscussion = useRef({ replies, verdicts, hasMore });
  useEffect(() => {
    latestDiscussion.current = { replies, verdicts, hasMore };
  }, [replies, verdicts, hasMore]);
  useEffect(
    () => () => {
      onDiscussionChange?.(latestDiscussion.current);
    },
    [onDiscussionChange],
  );
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [uploadStatus, setUploadStatus, uploadPercent] = useUploadStatus();
  const uploadedIds = useRef<string[] | null>(null);
  const [pending, setPending] = useState(false);
  const [review, setReview] = useState(reviewProp);
  useEffect(() => {
    onPendingChange?.(pending);
  }, [onPendingChange, pending]);
  const [reviewComplete, setReviewComplete] = useState(false);
  const [responseMode, setResponseMode] = useState<
    "APPROVED" | "COMMENT" | "CHALLENGED"
  >("APPROVED");
  const [confirmChallenge, setConfirmChallenge] = useState(false);
  // On phones the warning lands under the pinned send button. Show it.
  const revealConfirmation = useCallback(
    (alert: HTMLDivElement | null) =>
      alert?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different target needs a fresh verdict state
  useEffect(() => {
    setReviewComplete(false);
    setResponseMode("APPROVED");
    setConfirmChallenge(false);
  }, [targetId, targetType]);
  useEffect(() => {
    // Preserve the revision being reviewed while a response is in progress.
    if (!body.trim() && files.length === 0 && !pending) setReview(reviewProp);
  }, [body, files, pending, reviewProp]);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [composing, setComposing] = useState(false);
  const [showAttachments, setShowAttachments] = useState(false);
  const [visibleCount, setVisibleCount] = useState(compact ? 4 : 8);
  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const replyButtonRef = useRef<HTMLButtonElement>(null);
  const hiddenCount = Math.max(0, replies.length - visibleCount);
  const visibleReplies = chronological([
    ...replies.slice(-visibleCount),
    ...verdicts,
  ]);
  const reviewing = Boolean(review && !reviewComplete);
  const decision =
    reviewing && responseMode !== "COMMENT" ? responseMode : null;
  useEffect(() => {
    if (focusId)
      document
        .getElementById(`verdict-${focusId}`)
        ?.scrollIntoView({ block: "center" });
  }, [focusId]);

  useEffect(() => {
    if (expanded && composing) inputRef.current?.focus();
  }, [expanded, composing]);

  function openComposer() {
    // Mount during the tap so mobile browsers can open the keyboard.
    flushSync(() => {
      setExpanded(true);
      setComposing(true);
    });
    inputRef.current?.focus();
  }

  function toggleThread() {
    if (expanded && replies.length === 0) replyButtonRef.current?.focus();
    setExpanded((value) => !value);
    setComposing(false);
  }

  // Deep-linked threads (from the activity bell) open and scroll into view.
  useEffect(() => {
    if (defaultExpanded) {
      setExpanded(true);
      if (scrollOnExpand)
        anchorRef.current?.scrollIntoView({
          behavior: "instant",
          block: "center",
        });
    }
  }, [defaultExpanded, scrollOnExpand]);

  async function loadEarlier() {
    if (hiddenCount > 0) {
      setVisibleCount((count) => count + 10);
      return;
    }
    if (loadingEarlier || !replies[0]) return;
    setLoadingEarlier(true);
    setLoadError(null);
    try {
      const query = new URLSearchParams({
        targetType,
        targetId,
        before: replies[0].id,
      });
      const response = await appFetch(`/api/replies?${query}`);
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error ?? "Could not load replies.");
      setReplies((current) =>
        chronological([
          ...new Map(
            [...result.replies, ...current].map((row: SocialReply) => [
              row.id,
              row,
            ]),
          ).values(),
        ]),
      );
      setHasMore(result.hasMore);
      setVisibleCount((count) => count + result.replies.length);
    } catch {
      setLoadError("Could not load earlier replies. Try again.");
    } finally {
      setLoadingEarlier(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedBody = body.trim();
    if (pending || (decision ? !trimmedBody : !trimmedBody && !files.length))
      return;
    if (decision === "CHALLENGED" && !confirmChallenge) {
      setConfirmChallenge(true);
      return;
    }

    setPending(true);
    setError(null);
    const clearComposer = () => {
      setBody("");
      setFiles([]);
      setShowAttachments(false);
      uploadedIds.current = null;
      setConfirmChallenge(false);
    };
    try {
      const background = files.some((file) =>
        mediaMimeType(file).startsWith("video/"),
      );
      const mediaIds =
        uploadedIds.current ??
        (files.length
          ? await uploadMedia(files, setUploadStatus, {
              transferOnly: background,
            })
          : []);
      uploadedIds.current = mediaIds;
      if (background) {
        if (decision && review) {
          const input = { decision, note: trimmedBody, mediaIds };
          await handoffVideoPost(
            review.kind === "proof"
              ? {
                  kind: "proof-review",
                  input: { ...input, proofId: review.id },
                }
              : {
                  kind: "post-review",
                  input: {
                    ...input,
                    kind: review.kind,
                    id: review.id,
                    revision: review.approvalRevision,
                  },
                },
          );
          setReviewComplete(true);
        } else {
          await handoffVideoPost({
            kind: "reply",
            input: { targetType, targetId, body: trimmedBody, mediaIds },
          });
        }
        clearComposer();
        return;
      }
      const reviewUrl = review
        ? review.kind === "proof"
          ? `/api/proofs/${review.id}/review${mediaIds.length ? "/media" : ""}`
          : `/api/post-reviews${mediaIds.length ? "/media" : ""}`
        : "";
      const response = await appFetch(decision ? reviewUrl : "/api/replies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          decision && review
            ? {
                decision,
                note: trimmedBody,
                mediaIds,
                ...(review.kind === "proof"
                  ? {}
                  : {
                      kind: review.kind,
                      id: review.id,
                      revision: review.approvalRevision,
                    }),
              }
            : { targetType, targetId, body: trimmedBody, mediaIds },
        ),
      });
      const result = (await response.json()) as {
        reply?: SocialReply;
        error?: string;
        reviewStatus?: ThreadReviewResult["reviewStatus"];
        approvalCount?: number;
        requiredApprovals?: number;
        review?: {
          proofStatus: ThreadReviewResult["reviewStatus"];
          approvalCount: number;
          requiredApprovals: number;
        };
      };
      if (!response.ok || (!decision && !result.reply)) {
        setError(result.error ?? "Reply flopped. Try again.");
        return;
      }

      if (decision && review) {
        const progress = review.kind === "proof" ? result.review : result;
        const reviewStatus = progress
          ? "proofStatus" in progress
            ? progress.proofStatus
            : progress.reviewStatus
          : undefined;
        if (
          !progress ||
          !reviewStatus ||
          progress.approvalCount == null ||
          progress.requiredApprovals == null
        ) {
          // The write succeeded. Do not encourage a duplicate submission if a
          // future server returns an unexpected response shape.
          setReviewComplete(true);
          setLoadError(
            "Your review was saved. Refresh to see the latest discussion.",
          );
        } else {
          setReviewComplete(true);
          try {
            const query = new URLSearchParams({ targetType, targetId });
            const discussionResponse = await fetch(`/api/replies?${query}`, {
              cache: "no-store",
              signal: AbortSignal.timeout(20_000),
            });
            if (!discussionResponse.ok) throw new Error("Comments failed");
            const discussion = (await discussionResponse.json()) as {
              replies: SocialReply[];
              verdicts?: SocialReply[];
              hasMore: boolean;
            };
            setReplies(chronological(discussion.replies));
            setVerdicts(discussion.verdicts ?? []);
            setHasMore(discussion.hasMore);
            setLoadError(null);
          } catch {
            setLoadError(
              "Your review was saved. Refresh to see the latest discussion.",
            );
          }
          toast.add({
            title:
              decision === "CHALLENGED"
                ? review.kind === "proof"
                  ? "Proof challenged."
                  : "Post challenged."
                : reviewStatus === "APPROVED"
                  ? "Verified."
                  : "Approval saved. Waiting for more approvals.",
            type: decision === "CHALLENGED" ? "warning" : "success",
          });
          onReviewed?.({
            canReview: false,
            reviewStatus,
            approvalCount: progress.approvalCount,
            requiredApprovals: progress.requiredApprovals,
          });
        }
      } else if (result.reply) {
        setReplies((current) => [...current, result.reply as SocialReply]);
        onReplyCountChange?.(1);
        setVisibleCount((count) => count + 1);
      }
      clearComposer();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not post. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      ref={anchorRef}
      id={`thread-${targetId}`}
      className={cn(
        "flex w-full min-w-0 scroll-mt-20 flex-col",
        contained && "discussion-fill min-h-0 flex-1",
      )}
    >
      {!composerVisible && (
        <div className="-ml-2 flex flex-wrap items-center gap-x-1 text-muted-foreground">
          {replies.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleThread}
              aria-expanded={expanded}
              aria-controls={threadId}
              aria-label={`${expanded ? "Hide" : "View"} ${replies.length}${hasMore ? "+" : ""} ${replies.length === 1 ? "reply" : "replies"}. ${contextLabel}`}
            >
              <MessageCircle data-icon="inline-start" />
              {replies.length}
              {hasMore ? "+" : ""} {replies.length === 1 ? "reply" : "replies"}
              <ChevronDown
                data-icon="inline-end"
                className={expanded ? "rotate-180" : undefined}
              />
            </Button>
          ) : null}
          <Button
            ref={replyButtonRef}
            type="button"
            variant="ghost"
            size="sm"
            onClick={openComposer}
            aria-label={`${replyLabel}. ${contextLabel}`}
            aria-controls={threadId}
          >
            {replies.length === 0 ? (
              <MessageCircle data-icon="inline-start" />
            ) : null}
            <span className="truncate">{replyLabel}</span>
          </Button>
          {expanded && replies.length === 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleThread}
              aria-expanded={expanded}
              aria-controls={threadId}
            >
              Hide
            </Button>
          ) : null}
        </div>
      )}

      <div
        id={threadId}
        hidden={!expanded}
        className={cn(contained && "discussion-fill min-h-0 flex-1")}
      >
        {expanded ? (
          <div
            className={cn(
              "my-2 ml-1 flex min-w-0 flex-col gap-4 border-l-2 border-border pl-3 sm:pl-4",
              contained &&
                "discussion-fill my-0 ml-0 h-full min-h-0 border-l-0 pl-0 sm:pl-0 md:border-l md:pl-6",
            )}
          >
            <div
              className={cn(
                "flex min-w-0 flex-col gap-4",
                contained && "discussion-fill min-h-0 flex-1 overflow-y-auto",
              )}
            >
              {!composing && !composerVisible ? (
                <p className="text-xs text-muted-foreground">{contextLabel}</p>
              ) : null}
              {hiddenCount > 0 || hasMore ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 w-fit"
                  disabled={loadingEarlier}
                  onClick={loadEarlier}
                >
                  {loadingEarlier ? "Loading…" : "Load earlier replies"}
                </Button>
              ) : null}
              {loadError ? (
                <p role="alert" className="text-xs text-destructive">
                  {loadError}
                </p>
              ) : null}
              {visibleReplies.length > 0 ? (
                <div className="flex flex-col gap-4" aria-live="polite">
                  {visibleReplies.map((reply) => (
                    <ReplyItem
                      key={`${reply.verdict ? "verdict" : "reply"}-${reply.id}`}
                      reply={reply}
                      mine={
                        currentUserId != null &&
                        reply.author.id === currentUserId
                      }
                      onLiked={(state) => {
                        const update = (current: SocialReply[]) =>
                          current.map((item) =>
                            item.id === reply.id ? { ...item, ...state } : item,
                          );
                        if (reply.verdict) setVerdicts(update);
                        else setReplies(update);
                      }}
                      onEdited={(updated) =>
                        setReplies((current) =>
                          current.map((item) =>
                            item.id === updated.id
                              ? { ...item, ...updated }
                              : item,
                          ),
                        )
                      }
                      onDeleted={(id) => {
                        setReplies((current) =>
                          current.filter((item) => item.id !== id),
                        );
                        onReplyCountChange?.(-1);
                      }}
                    />
                  ))}
                </div>
              ) : contained ? (
                <p className="text-sm text-muted-foreground">
                  No comments yet. Start the conversation.
                </p>
              ) : null}
            </div>

            {composing || composerVisible ? (
              <form onSubmit={submit} className="w-full shrink-0">
                <FieldGroup className="gap-2">
                  {reviewing && (
                    <Field>
                      <FieldLabel id={`${threadId}-response`}>
                        Your response
                      </FieldLabel>
                      <ToggleGroup
                        aria-labelledby={`${threadId}-response`}
                        disabled={pending}
                        value={[responseMode]}
                        onValueChange={(value) => {
                          if (!value[0]) return;
                          setResponseMode(value[0] as typeof responseMode);
                          setConfirmChallenge(false);
                          setError(null);
                        }}
                        variant="outline"
                        spacing={1}
                        className="discussion-response-modes w-full"
                      >
                        <ToggleGroupItem
                          value="APPROVED"
                          data-tone="success"
                          className="flex-1"
                        >
                          <Check /> Approve
                        </ToggleGroupItem>
                        <ToggleGroupItem value="COMMENT" className="flex-1">
                          <MessageCircle /> Comment only
                        </ToggleGroupItem>
                        <ToggleGroupItem
                          value="CHALLENGED"
                          data-tone="destructive"
                          className="flex-1"
                        >
                          <MessageSquareWarning /> Challenge
                        </ToggleGroupItem>
                      </ToggleGroup>
                      {decision === "CHALLENGED" && (
                        <FieldDescription>
                          {review?.kind === "proof"
                            ? "A challenge sends the task back to open."
                            : "A challenge stops verification for this post."}
                        </FieldDescription>
                      )}
                    </Field>
                  )}
                  <Field data-invalid={Boolean(error)}>
                    <FieldLabel
                      htmlFor={inputId}
                      className={decision ? undefined : "sr-only"}
                    >
                      {decision === "CHALLENGED"
                        ? "What needs fixing"
                        : decision === "APPROVED"
                          ? "Add a comment to approve"
                          : contextLabel}
                    </FieldLabel>
                    <MentionTextarea
                      id={inputId}
                      ref={inputRef}
                      value={body}
                      onValueChange={(value) => {
                        setBody(value);
                        setConfirmChallenge(false);
                        setError(null);
                      }}
                      onKeyDown={(event) => {
                        if (
                          !event.nativeEvent.isComposing &&
                          event.key === "Enter" &&
                          (event.metaKey || event.ctrlKey)
                        ) {
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                      maxLength={500}
                      placeholder={
                        decision === "CHALLENGED"
                          ? "What is missing or incorrect?"
                          : decision === "APPROVED"
                            ? "What did you think?"
                            : commenting
                              ? "Write a comment…"
                              : "Write a reply…"
                      }
                      aria-invalid={Boolean(error)}
                      disabled={pending}
                      className="min-h-16 resize-none"
                      rows={1}
                    />
                    <FieldError>{error}</FieldError>
                  </Field>
                  {showAttachments ? (
                    <MediaPicker
                      files={files}
                      onChange={(next) => {
                        setFiles(next);
                        uploadedIds.current = null;
                        setConfirmChallenge(false);
                      }}
                      disabled={pending}
                    />
                  ) : null}
                  {pending && uploadStatus ? (
                    <UploadStatus
                      status={uploadStatus}
                      percent={uploadPercent}
                    />
                  ) : null}
                  {confirmChallenge && decision === "CHALLENGED" && (
                    <Alert
                      className="discussion-confirm"
                      ref={revealConfirmation}
                    >
                      <MessageSquareWarning />
                      <AlertDescription>
                        {review?.kind === "proof"
                          ? "This sends the task back to open. Confirm your challenge below."
                          : "This stops verification for the post. Confirm your challenge below."}
                      </AlertDescription>
                    </Alert>
                  )}
                  <div
                    className={cn(
                      "flex flex-wrap items-center gap-2",
                      contained &&
                        "discussion-actions sticky bottom-0 bg-popover pt-2",
                    )}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => setShowAttachments((value) => !value)}
                      aria-expanded={showAttachments}
                    >
                      <Paperclip data-icon="inline-start" />
                      {files.length ? `${files.length} attached` : "Attach"}
                    </Button>
                    <span
                      className={cn(
                        "ml-auto min-w-0 truncate text-xs text-muted-foreground tabular-nums",
                        body.trim().length < 400 && "max-sm:hidden",
                      )}
                    >
                      {body.trim().length >= 400
                        ? `${body.trim().length}/500`
                        : composerVisible
                          ? "Visible to your circle"
                          : null}
                    </span>
                    {!composerVisible && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        onClick={() => {
                          setComposing(false);
                          if (replies.length === 0) setExpanded(false);
                          replyButtonRef.current?.focus();
                        }}
                      >
                        Close
                      </Button>
                    )}
                    <Button
                      type="submit"
                      size="sm"
                      className={cn(
                        body.trim().length < 400 && "max-sm:ml-auto",
                      )}
                      disabled={
                        pending ||
                        (decision
                          ? body.trim().length === 0
                          : body.trim().length === 0 && files.length === 0)
                      }
                      variant={
                        decision === "CHALLENGED" ? "destructive" : "default"
                      }
                    >
                      {pending ? (
                        <Spinner data-icon="inline-start" />
                      ) : decision === "APPROVED" ? (
                        <Check data-icon="inline-start" />
                      ) : decision === "CHALLENGED" ? (
                        <MessageSquareWarning data-icon="inline-start" />
                      ) : (
                        <Send data-icon="inline-start" />
                      )}
                      {pending
                        ? "Sending…"
                        : decision === "APPROVED"
                          ? "Approve & comment"
                          : decision === "CHALLENGED"
                            ? confirmChallenge
                              ? "Confirm challenge"
                              : "Challenge post"
                            : commenting
                              ? "Comment"
                              : "Reply"}
                    </Button>
                  </div>
                </FieldGroup>
              </form>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
