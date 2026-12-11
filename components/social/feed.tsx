"use client";

import { Camera } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { WebAd } from "@/components/ads/web-ad";
import { PostCard } from "@/components/social/post-card";
import { useSocial } from "@/components/social/social-provider";
import { SoloInviteActions } from "@/components/social/solo-invite";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { routeSnapshotEvent } from "@/lib/app-refresh";
import { reconcileFeed, refreshFeedPages } from "@/lib/feed-state";
import { LiveRefresh } from "@/lib/live-refresh";
import { type FeedPage, type FeedPost, postKey } from "@/lib/social-types";

export function Feed({
  initial,
  memberId,
  reviewOnly = false,
  timelineOnly = false,
  webAds = false,
  ad,
}: {
  initial: FeedPage;
  memberId?: string;
  reviewOnly?: boolean;
  timelineOnly?: boolean;
  webAds?: boolean;
  ad?: React.ReactElement | null;
}) {
  const { feeds, openComposer, postRevision, solo } = useSocial();
  const key = reviewOnly
    ? "!review"
    : timelineOnly
      ? "!timeline"
      : (memberId ?? "home");
  const signature = JSON.stringify(initial);
  const previousSignature = useRef(signature);
  const [page, setPage] = useState<FeedPage>(() => {
    const cached = feeds.get(key);
    return cached
      ? cached.serverSignature === signature
        ? cached
        : reconcileFeed(cached, initial)
      : initial;
  });
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<"older" | "sync" | null>(null);
  const controller = useRef<AbortController | null>(null);
  const requestEpoch = useRef(0);
  const syncQueue = useRef<LiveRefresh | null>(null);
  const sync = useEffectEvent(async () => {
    // The route owns the first page. Only fetch beyond that server snapshot
    // when the reader has loaded older posts, never refetch the same first page.
    if (page.items.length > initial.items.length) await load("sync", initial);
  });
  useEffect(() => {
    const queue = new LiveRefresh(() => sync());
    window.addEventListener(routeSnapshotEvent, queue.request);
    syncQueue.current = queue;
    return () => {
      window.removeEventListener(routeSnapshotEvent, queue.request);
      queue.dispose();
    };
  }, []);
  useEffect(() => {
    if (postRevision > 0) {
      const cached = feeds.get(key);
      if (cached) setPage(cached);
    }
  }, [postRevision, feeds, key]);
  useEffect(() => {
    if (previousSignature.current !== signature) {
      previousSignature.current = signature;
      requestEpoch.current += 1;
      controller.current?.abort();
      setPage((current) => reconcileFeed(current, initial));
    }
  }, [initial, signature]);
  useEffect(() => {
    feeds.set(key, { ...page, serverSignature: previousSignature.current });
  }, [page, feeds, key]);
  useEffect(
    () => () => {
      requestEpoch.current += 1;
      controller.current?.abort();
    },
    [],
  );

  async function load(mode: "older" | "sync", initialPage?: FeedPage) {
    if (inFlight.current) {
      if (mode === "sync") throw new Error("A feed read is already running.");
      return;
    }
    inFlight.current = true;
    if (mode !== "sync") {
      setBusy(true);
      setError(null);
    }
    const epoch = ++requestEpoch.current;
    const request = new AbortController();
    controller.current = request;
    try {
      async function readPage(cursor?: string): Promise<FeedPage> {
        const query = new URLSearchParams();
        if (memberId) query.set("memberId", memberId);
        if (reviewOnly) query.set("filter", "review");
        if (timelineOnly) query.set("filter", "timeline");
        if (cursor) query.set("cursor", cursor);
        const response = await fetch(`/api/feed?${query}`, {
          cache: "no-store",
          signal: AbortSignal.any([
            request.signal,
            AbortSignal.timeout(20_000),
          ]),
        });
        if (!response.ok || requestEpoch.current !== epoch)
          throw new Error("Could not load posts.");
        return response.json();
      }
      const fresh =
        mode !== "older"
          ? await refreshFeedPages(page, readPage, initialPage)
          : await readPage(page.nextCursor ?? undefined);
      if (requestEpoch.current !== epoch) {
        if (mode === "sync")
          throw new Error("The feed changed during synchronization.");
        return;
      }
      setPage((current) =>
        mode !== "older"
          ? fresh
          : {
              items: [
                ...current.items,
                ...fresh.items.filter(
                  (p) =>
                    !current.items.some((old) => postKey(old) === postKey(p)),
                ),
              ],
              nextCursor: fresh.nextCursor,
            },
      );
      setError(null);
    } catch (error) {
      if (requestEpoch.current === epoch) setError(mode);
      if (mode === "sync") throw error;
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  const sentinel = useRef<HTMLDivElement>(null);
  const loadOlder = useEffectEvent(() => {
    if (page.nextCursor && !inFlight.current && !error) void load("older");
  });
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !page.nextCursor || error || busy) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadOlder();
      },
      { rootMargin: "400px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [page.nextCursor, error, busy]);

  const cards = page.items.map((post) => (
    <PostCard
      key={postKey(post)}
      post={post}
      onChange={(patch) =>
        setPage((current) => ({
          ...current,
          items:
            reviewOnly && "canReview" in patch && patch.canReview === false
              ? current.items.filter((item) => postKey(item) !== postKey(post))
              : current.items.map((item) =>
                  postKey(item) === postKey(post)
                    ? ({ ...item, ...patch } as FeedPost)
                    : item,
                ),
        }))
      }
    />
  ));
  const stream = cards.flatMap((card, index) => {
    if (!webAds) return [card];
    // The existing AdSense placement takes the tenth post's single ad slot.
    if (index === 9 && ad) return [card, ad];
    const placement = index % 2 === 0 ? "native" : "rectangle";
    return [
      card,
      // biome-ignore lint/suspicious/noArrayIndexKey: Ad frames belong to feed positions so new posts do not remount every loaded ad.
      <WebAd key={`web-ad-${index}`} placement={placement} />,
    ];
  });

  return (
    <section
      className="feed-stream"
      data-feed-has-more={Boolean(page.nextCursor && !error)}
      aria-label={
        reviewOnly
          ? "Proofs needing your verdict"
          : memberId
            ? "Member posts"
            : "Circle timeline"
      }
    >
      <div className="feed-toolbar">
        <h2 className="text-xs font-medium text-muted-foreground">
          {reviewOnly
            ? "Waiting for your verdict"
            : memberId
              ? "Posts"
              : "Latest from your circle"}
        </h2>
      </div>
      {error && (
        <Alert variant="destructive" className="my-4">
          <AlertTitle>
            {error === "sync"
              ? "Updates interrupted"
              : "Could not load older posts"}
          </AlertTitle>
          <AlertDescription>
            {error === "sync"
              ? "Trying to reconnect automatically."
              : "Check your connection and try again."}
            <Button
              variant="link"
              disabled={busy}
              onClick={() =>
                error === "older"
                  ? void load("older")
                  : syncQueue.current?.request()
              }
            >
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {page.items.length ? (
        stream
      ) : (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Camera />
            </EmptyMedia>
            <EmptyTitle>
              {reviewOnly
                ? solo
                  ? "Nobody to review yet"
                  : "No posts to review"
                : "No posts yet"}
            </EmptyTitle>
            <EmptyDescription>
              {reviewOnly
                ? solo
                  ? "You're the only one in this circle, so your tasks count as done without a vote. Invite friends to review each other's proof here."
                  : "Check the feed for other posts."
                : memberId
                  ? "Their proof and check-ins will appear here."
                  : solo
                    ? "Post some proof or check in. Invite friends to see their posts here too."
                    : "Post some proof or check in."}
            </EmptyDescription>
          </EmptyHeader>
          {!memberId && !reviewOnly && (
            <Button onClick={() => openComposer()}>Create a post</Button>
          )}
          {solo && !memberId && reviewOnly && <SoloInviteActions />}
        </Empty>
      )}
      <div ref={sentinel} aria-hidden="true" />
      {page.nextCursor ? (
        <Button
          variant="outline"
          className="my-6 self-center"
          disabled={busy}
          onClick={() => load("older")}
        >
          {busy && <Spinner data-icon="inline-start" />}Load older
        </Button>
      ) : (
        page.items.length > 0 && (
          <p className="py-8 text-center text-xs text-muted-foreground">
            That’s everything for now.
          </p>
        )
      )}
    </section>
  );
}
