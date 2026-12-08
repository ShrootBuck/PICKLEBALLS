"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress";
import { toast } from "@/components/ui/toast";
import { appFetch, requestAppRefresh } from "@/lib/app-refresh";
import type { MediaPost } from "@/lib/media-post-policy";
import { postHref } from "@/lib/navigation";
import { watchRealtime } from "@/lib/watch-realtime";

type PendingPost = {
  id: string;
  proofId: string | null;
  error: string | null;
  progress: number;
  kind?: MediaPost["kind"];
  published?: boolean;
};

const postLabels = {
  "check-in": "check-in",
  reply: "reply",
  "proof-review": "review",
  "post-review": "review",
};

export async function handoffVideoPost(post: MediaPost) {
  const response = await appFetch("/api/media/publish", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(post),
    keepalive: true,
  });
  const result = await response.json();
  if (!response.ok || !result.pending?.id)
    throw new Error(
      result.error ?? "Could not save your submission. Try again.",
    );
  window.dispatchEvent(new Event("pb:media-pending"));
  toast.add({
    title: "Upload complete",
    description: `You can leave now. We’ll post your ${postLabels[post.kind]} when the video is ready.`,
    type: "info",
  });
}

// Photos usually finish in a moment. Only work that takes longer than this
// earns a status line; anything quicker just appears in the feed.
const quietMs = 1500;

export function PendingMediaPosts({ circleId }: { circleId: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [posts, setPosts] = useState<PendingPost[]>([]);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const announced = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Recheck once on navigation because this shell persists across pages.
  useEffect(() => {
    const controller = new AbortController();
    let requestVersion = 0;
    // Completed submissions are announced once, then cleared.
    function announce(post: PendingPost) {
      const { proofId } = post;
      requestAppRefresh();
      toast.add({
        title: post.kind
          ? `Your ${postLabels[post.kind]} was posted`
          : "Proof posted",
        type: "success",
        ...(proofId
          ? {
              actionProps: {
                children: "View",
                onClick: () =>
                  router.push(postHref(circleId, "proof", proofId)),
              },
            }
          : {}),
      });
      void fetch("/api/media/pending", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: post.id,
          action: "dismiss",
          post: Boolean(post.kind),
        }),
      }).catch(() => {});
    }
    async function refresh() {
      const version = ++requestVersion;
      try {
        const response = await fetch("/api/media/pending?posts=1", {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(20_000),
          ]),
        });
        if (!response.ok) throw new Error("Could not load processing posts.");
        const { pending, posts = [] } = (await response.json()) as {
          pending: PendingPost[];
          posts?: Omit<PendingPost, "proofId">[];
        };
        if (controller.signal.aborted || version !== requestVersion) return;
        const submissions = [
          ...pending,
          ...posts.map((post) => ({ ...post, proofId: null })),
        ];
        setPosts(
          submissions.filter((post) => !post.proofId && !post.published),
        );
        for (const post of submissions) {
          if (post.proofId || post.published) {
            if (announced.current.has(post.id)) continue;
            announced.current.add(post.id);
            announce({ ...post, proofId: post.proofId });
          } else if (!post.error && !timers.current.has(post.id))
            timers.current.set(
              post.id,
              setTimeout(
                () => setShown((current) => new Set(current).add(post.id)),
                quietMs,
              ),
            );
        }
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      }
    }
    const live = watchRealtime(refresh, (event) => event.type === "media", [
      "pb:media-pending",
    ]);
    return () => {
      controller.abort();
      live.dispose();
    };
  }, [pathname]);

  async function act(post: PendingPost, action: "retry" | "dismiss") {
    setBusy(post.id);
    try {
      const response = await fetch("/api/media/pending", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: post.id, action, post: Boolean(post.kind) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (action === "dismiss") {
        setPosts((current) => current.filter((item) => item.id !== post.id));
      }
      window.dispatchEvent(new Event("pb:media-pending"));
    } catch (error) {
      toast.add({
        title:
          error instanceof Error ? error.message : "Could not update the post.",
        type: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  const visible = posts.filter((post) => post.error || shown.has(post.id));
  if (!visible.length) return null;
  return (
    <aside
      className="flex max-h-[30dvh] shrink-0 flex-col gap-3 overflow-y-auto border-b px-4 py-3 md:px-7"
      aria-label="Your processing posts"
    >
      {visible.map((post) =>
        post.error ? (
          <Alert
            key={post.id}
            className="shrink-0"
            variant="destructive"
            role="alert"
          >
            <AlertTitle>
              Your {post.kind ? postLabels[post.kind] : "proof"} needs attention
            </AlertTitle>
            <AlertDescription>
              {post.error}
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === post.id}
                  onClick={() => void act(post, "retry")}
                >
                  Retry processing
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === post.id}
                  onClick={() => void act(post, "dismiss")}
                >
                  Remove submission
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : (
          <div
            key={post.id}
            className="shrink-0 animate-[rise-in_0.4s_var(--ease-snappy)_backwards]"
          >
            {/* Videos report real progress; photos and early steps sweep. */}
            <Progress value={post.progress > 0 ? post.progress : null}>
              <ProgressLabel>
                Posting your {post.kind ? postLabels[post.kind] : "proof"}
              </ProgressLabel>
              {post.progress > 0 && <ProgressValue />}
            </Progress>
            <p className="mt-2 text-muted-foreground text-xs">
              Upload complete. You can close this page. We’ll post it when the
              video is ready.
            </p>
          </div>
        ),
      )}
    </aside>
  );
}
