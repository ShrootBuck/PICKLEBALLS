"use client";

import {
  Copy,
  ExternalLink,
  Gavel,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Trash2,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DeleteAction } from "@/components/settings/delete-action";
import { LikedBy } from "@/components/social/liked-by";
import { PostBody } from "@/components/social/post-body";
import { useSocial } from "@/components/social/social-provider";
import {
  SocialReplyThread,
  type ThreadReply,
  type ThreadReviewResult,
} from "@/components/squad/social-reply-thread";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { appFetch, refreshEvent } from "@/lib/app-refresh";
import { safetyHref } from "@/lib/moderation-types";
import { memberHref, postHref } from "@/lib/navigation";
import { affects } from "@/lib/realtime-resources";
import { screenTimeWeekLabel } from "@/lib/screen-time";
import type { InteractivePost } from "@/lib/social-types";
import { watchRealtime } from "@/lib/watch-realtime";

function likeTarget(post: InteractivePost) {
  return post.kind === "proof"
    ? "PROOF"
    : post.kind === "streak"
      ? "STREAK_EVENT"
      : post.kind === "screen-time"
        ? "SCREEN_TIME"
        : "CHECK_IN_UPDATE";
}

async function copyPostLink(post: InteractivePost) {
  try {
    await navigator.clipboard.writeText(
      new URL(
        postHref(post.circleId, post.kind, post.id),
        window.location.origin,
      ).href,
    );
    toast.add({
      title: "Post link copied. Only people in this circle can open it.",
      type: "success",
    });
  } catch {
    toast.add({
      title: "Could not copy the link. Open the post to copy its address.",
      type: "error",
    });
  }
}

export function PostMenu({
  post,
  detail = false,
}: {
  post: InteractivePost;
  detail?: boolean;
}) {
  const { viewer, removePost } = useSocial();
  const [deleting, setDeleting] = useState(false);
  const mine = post.author.id === viewer.id;
  return (
    <>
      {mine && post.kind !== "streak" && (
        <DeleteAction
          open={deleting}
          onOpenChange={setDeleting}
          hideTrigger
          label={post.kind === "proof" ? "Remove proof" : "Delete post"}
          title={
            post.kind === "proof"
              ? "Remove this task's proof?"
              : "Delete this post?"
          }
          description={
            post.kind === "proof"
              ? "This permanently removes all proof versions, attachments, reviews, and comments for this task. A verified result stays verified. Unreviewed proof can no longer receive approvals. Your task stays in history."
              : post.kind === "screen-time"
                ? "This removes your submission and screenshots for this week, including earlier reads, comments, and likes. You can submit again during the reporting window."
                : "This permanently removes this check-in, its attachments, comments, and likes. Earlier check-ins stay in your history."
          }
          endpoint={`/api/content/${post.kind}/${post.id}`}
          body={{ circleId: post.circleId }}
          redirectTo={detail ? "/" : undefined}
          onDeleted={() => removePost(post)}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon-sm" aria-label="Post options" />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuItem
              render={
                <Link href={postHref(post.circleId, post.kind, post.id)} />
              }
            >
              <ExternalLink />
              Open post
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void copyPostLink(post)}>
              <Copy />
              Copy link
            </DropdownMenuItem>
            {!mine && (
              <DropdownMenuItem
                render={<Link href={safetyHref(post.kind, post.id)} />}
              >
                Report or block
              </DropdownMenuItem>
            )}
            {mine && post.kind !== "streak" && (
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setDeleting(true)}
              >
                <Trash2 />
                {post.kind === "proof" ? "Remove proof" : "Delete post"}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              render={
                <Link
                  href={
                    post.author.id === viewer.id
                      ? "/profile"
                      : memberHref(post.circleId, post.author.id)
                  }
                />
              }
            >
              <UserRound />
              View profile
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export function PostInteractions({
  post,
  onChange,
  onCommentsOpenChange,
}: {
  post: InteractivePost;
  onChange?: (patch: Partial<InteractivePost>) => void;
  onCommentsOpenChange?: (open: boolean) => void;
}) {
  const { viewer, patchPost } = useSocial();
  const [like, setLike] = useState({
    likeCount: post.likeCount,
    likedByMe: post.likedByMe,
  });
  const [busy, setBusy] = useState(false);
  const [popped, setPopped] = useState(false);
  const inFlight = useRef(false);
  const [commentCount, setCommentCount] = useState(post.commentCount);
  useEffect(() => {
    if (!inFlight.current)
      setLike({ likeCount: post.likeCount, likedByMe: post.likedByMe });
  }, [post.likeCount, post.likedByMe]);
  useEffect(() => setCommentCount(post.commentCount), [post.commentCount]);
  async function toggleLike() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const previous = like;
    const liked = !previous.likedByMe;
    setPopped(liked);
    setLike({
      likedByMe: liked,
      likeCount: Math.max(0, previous.likeCount + (liked ? 1 : -1)),
    });
    try {
      const response = await appFetch("/api/likes", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          targetType: likeTarget(post),
          targetId: post.id,
          liked,
        }),
      });
      if (!response.ok) throw new Error("Like failed");
      const result: { likeCount: number; likedByMe: boolean } =
        await response.json();
      setLike(result);
      patchPost(post, result);
      onChange?.(result);
    } catch {
      setLike(previous);
      toast.add({
        title: "Could not save your like. Try again.",
        type: "error",
      });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        aria-label={like.likedByMe ? "Unlike post" : "Like post"}
        aria-pressed={like.likedByMe}
        className="like-button"
        aria-busy={busy}
        onClick={toggleLike}
      >
        <Heart
          data-icon="inline-start"
          data-pop={popped || undefined}
          fill={like.likedByMe ? "currentColor" : "none"}
          onAnimationEnd={() => setPopped(false)}
        />
        {like.likeCount === 0 && "Like"}
      </Button>
      <LikedBy
        key={`likes:${post.kind}:${post.id}`}
        targetType={likeTarget(post)}
        targetId={post.id}
        count={like.likeCount}
        label="this post"
        disabled={busy}
      />
      <PostComments
        key={`${post.kind}:${post.id}`}
        post={post}
        viewerId={viewer.id}
        count={commentCount}
        onOpenChange={onCommentsOpenChange}
        onCountChange={(delta) => {
          const count = Math.max(0, commentCount + delta);
          setCommentCount(count);
          patchPost(post, { commentCount: count });
          onChange?.({ commentCount: count });
        }}
        onReviewed={(result) => {
          const count = commentCount + 1;
          const patch = { ...result, commentCount: count };
          setCommentCount(count);
          patchPost(post, patch);
          onChange?.(patch);
        }}
      />
    </div>
  );
}

function PostComments({
  post,
  viewerId,
  count,
  onOpenChange,
  onCountChange,
  onReviewed,
}: {
  post: InteractivePost;
  viewerId: string;
  count: number;
  onOpenChange?: (open: boolean) => void;
  onCountChange: (delta: number) => void;
  onReviewed: (result: ThreadReviewResult) => void;
}) {
  const [open, setOpen] = useState(false);
  // Keep evidence and its revision together while the discussion is open.
  const [snapshot, setSnapshot] = useState(post);
  const [mobilePostOpen, setMobilePostOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [discussion, setDiscussion] = useState<{
    replies: ThreadReply[];
    verdicts?: ThreadReply[];
    hasMore: boolean;
  } | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const targetType = likeTarget(post);
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt retries a failed comments request
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError(false);
    const query = new URLSearchParams({ targetType, targetId: post.id });
    const live = watchRealtime(
      async () => {
        try {
          const response = await fetch(`/api/replies?${query}`, {
            cache: "no-store",
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(20_000),
            ]),
          });
          if (!response.ok) throw new Error("Comments failed");
          const data = await response.json();
          if (!controller.signal.aborted) {
            setDiscussion(data);
            setError(false);
          }
        } catch (error) {
          if (!controller.signal.aborted) {
            setError(true);
            throw error;
          }
        }
      },
      (event) => affects(event, "comments", "circles"),
      [refreshEvent],
    );
    return () => {
      controller.abort();
      live.dispose();
    };
  }, [open, attempt, post.id, targetType]);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (pending) return;
        if (value) {
          setSnapshot(post);
          setMobilePostOpen(false);
        }
        setOpen(value);
        onOpenChange?.(value);
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Open ${count} comments`}
          />
        }
      >
        <MessageCircle data-icon="inline-start" />
        <span className="tabular-nums">{count || "Comment"}</span>
      </DialogTrigger>
      {post.canReview && (
        <DialogTrigger render={<Button size="sm" />}>
          <Gavel data-icon="inline-start" />
          {post.kind === "proof" ? "Review proof" : "Review post"}
        </DialogTrigger>
      )}
      <DialogContent
        className="post-comments-dialog"
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>
            {post.kind === "proof"
              ? "Proof and comments"
              : post.kind === "streak"
                ? "Streak and comments"
                : post.kind === "screen-time"
                  ? "Screen time and comments"
                  : "Check-in and comments"}
          </DialogTitle>
          <DialogDescription>
            {post.author.name} ·{" "}
            {post.kind === "proof"
              ? post.title
              : post.kind === "streak"
                ? post.streakTitle
                : post.kind === "screen-time"
                  ? screenTimeWeekLabel(post.weekStart)
                  : "Check-in"}
            {snapshot.reviewStatus === "PENDING" &&
              snapshot.requiredApprovals > 0 && (
                <>
                  {" · "}
                  {snapshot.approvalCount}/{snapshot.requiredApprovals}{" "}
                  approvals
                </>
              )}
          </DialogDescription>
        </DialogHeader>
        <div className="post-discussion-layout">
          <div className="post-discussion-post">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="post-discussion-post-toggle"
              aria-expanded={mobilePostOpen}
              aria-controls={`discussion-post-${post.id}`}
              onClick={() => setMobilePostOpen((value) => !value)}
            >
              {mobilePostOpen ? "Hide post" : "View post"}
            </Button>
            <div
              id={`discussion-post-${post.id}`}
              className="post-discussion-body"
              data-mobile-collapsed={!mobilePostOpen || undefined}
            >
              <PostBody post={snapshot} />
            </div>
          </div>
          <section className="post-discussion-comments" aria-label="Comments">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>
                  Could not load comments.{" "}
                  <Button
                    variant="link"
                    onClick={() => setAttempt((value) => value + 1)}
                  >
                    Try again
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {discussion ? (
              <SocialReplyThread
                targetType={targetType}
                targetId={post.id}
                initialReplies={discussion.replies}
                initialVerdicts={discussion.verdicts}
                initialHasMore={discussion.hasMore}
                onDiscussionChange={setDiscussion}
                currentUserId={viewerId}
                contextLabel="Visible to everyone in your circle"
                replyLabel="Add a comment"
                defaultExpanded
                composerVisible
                scrollOnExpand={false}
                onReplyCountChange={onCountChange}
                review={
                  snapshot.canReview
                    ? snapshot.kind === "proof"
                      ? { kind: "proof", id: snapshot.id }
                      : {
                          kind: snapshot.kind,
                          id: snapshot.id,
                          approvalRevision: snapshot.approvalRevision,
                        }
                    : undefined
                }
                onReviewed={(result) => {
                  setSnapshot((current) => ({ ...current, ...result }));
                  onReviewed(result);
                }}
                onPendingChange={setPending}
                contained
              />
            ) : !error ? (
              <output className="flex min-h-64 flex-col gap-5">
                <span className="sr-only">Loading comments</span>
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-4/5" />
                <Skeleton className="h-24 w-full" />
              </output>
            ) : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
