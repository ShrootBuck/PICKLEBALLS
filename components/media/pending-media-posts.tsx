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
import { requestAppRefresh } from "@/lib/app-refresh";
import { postHref } from "@/lib/navigation";
import { watchRealtime } from "@/lib/watch-realtime";

type PendingPost = {
  id: string;
  proofId: string | null;
  error: string | null;
  progress: number;
};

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
    // A posted proof is announced once, then cleared so it never lingers here.
    function announce(post: PendingPost & { proofId: string }) {
      requestAppRefresh();
      toast.add({
        title: "Proof posted",
        type: "success",
        actionProps: {
          children: "View",
          onClick: () => router.push(postHref(circleId, "proof", post.proofId)),
        },
      });
      void fetch("/api/media/pending", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: post.id, action: "dismiss" }),
      }).catch(() => {});
    }
    async function refresh() {
      const version = ++requestVersion;
      try {
        const response = await fetch("/api/media/pending", {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(20_000),
          ]),
        });
        if (!response.ok) throw new Error("Could not load processing posts.");
        const { pending } = (await response.json()) as {
          pending: PendingPost[];
        };
        if (controller.signal.aborted || version !== requestVersion) return;
        setPosts(pending.filter((post) => !post.proofId));
        for (const post of pending) {
          if (post.proofId) {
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

  async function act(id: string, action: "retry" | "dismiss") {
    setBusy(id);
    try {
      const response = await fetch("/api/media/pending", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (action === "dismiss") {
        setPosts((current) => current.filter((post) => post.id !== id));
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
            <AlertTitle>Your proof needs attention</AlertTitle>
            <AlertDescription>
              {post.error}
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === post.id}
                  onClick={() => void act(post.id, "retry")}
                >
                  Retry processing
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === post.id}
                  onClick={() => void act(post.id, "dismiss")}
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
              <ProgressLabel>Posting your proof</ProgressLabel>
              {post.progress > 0 && <ProgressValue />}
            </Progress>
            <p className="mt-2 text-muted-foreground text-xs">
              Your upload is done and we're finishing up on our end. Feel free
              to leave this page; your post will show up in the feed when it's
              ready.
            </p>
          </div>
        ),
      )}
    </aside>
  );
}
