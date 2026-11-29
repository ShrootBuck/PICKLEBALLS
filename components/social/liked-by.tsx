"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { PostLikesPage } from "@/lib/post-likes";

export function LikedBy({
  targetType,
  targetId,
  count,
  label,
  disabled = false,
  size = "sm",
}: {
  targetType:
    | "PROOF"
    | "CHECK_IN_UPDATE"
    | "REPLY"
    | "REVIEW"
    | "STREAK_EVENT"
    | "SCREEN_TIME";
  targetId: string;
  count: number;
  label: string;
  disabled?: boolean;
  size?: "sm" | "xs";
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PostLikesPage | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt retries the current page
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    const query = new URLSearchParams({ targetType, targetId });
    if (cursor) query.set("after", cursor);
    async function load() {
      try {
        const response = await fetch(`/api/likes?${query}`, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(20_000),
          ]),
        });
        if (!response.ok) throw new Error("Could not load likes");
        const page: PostLikesPage = await response.json();
        if (!controller.signal.aborted) {
          setData((previous) => ({
            ...page,
            people:
              cursor && previous
                ? [
                    ...previous.people,
                    ...page.people.filter(
                      (person) =>
                        !previous.people.some(
                          (existing) => existing.id === person.id,
                        ),
                    ),
                  ]
                : page.people,
          }));
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [open, targetType, targetId, cursor, attempt]);

  if (count === 0 && !open) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value) {
          setData(null);
          setCursor(null);
          setError(false);
          setLoading(true);
        }
        setOpen(value);
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size={size}
            className={size === "xs" ? "text-muted-foreground" : undefined}
            disabled={disabled}
            aria-label={`See who liked ${label}`}
            title="See who liked this"
          />
        }
      >
        <span className="tabular-nums">
          {count} {count === 1 ? "like" : "likes"}
        </span>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Liked by</DialogTitle>
          <DialogDescription>People who liked {label}.</DialogDescription>
        </DialogHeader>
        {data && data.people.length > 0 && (
          <ul
            className="flex max-h-[50dvh] flex-col gap-4 overflow-y-auto py-1"
            aria-label="People who liked this"
          >
            {data.people.map((person) => (
              <li key={person.id} className="flex min-w-0 items-center gap-3">
                <Avatar>
                  <AvatarImage
                    userId={person.id}
                    src={person.image ?? undefined}
                    alt=""
                  />
                  <AvatarFallback>
                    {person.initials || person.name.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="min-w-0 break-words font-medium">
                  {person.name}
                </span>
              </li>
            ))}
          </ul>
        )}
        {loading && (
          <output className="flex flex-col gap-3">
            <span className="sr-only">Loading likes</span>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-3/4" />
          </output>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>
              Could not load likes.{" "}
              <Button
                variant="link"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {data?.people.length === 0 && !loading && !error && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No likes yet</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
        {data?.nextCursor && !loading && !error && (
          <Button
            variant="outline"
            onClick={() => {
              setLoading(true);
              setCursor(data.nextCursor);
            }}
          >
            Load more
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
