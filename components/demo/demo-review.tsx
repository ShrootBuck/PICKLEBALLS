"use client";

import { BadgeCheck, Check, RotateCcw } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Verdict = "approved" | "challenged" | "pending";
const storageKey = "pb.demo.physics-review.v1";
const ReviewContext = createContext<{
  ready: boolean;
  verdict: Verdict;
  save: (value: Verdict) => void;
} | null>(null);

export function DemoReviewProvider({ children }: { children: ReactNode }) {
  const [verdict, setVerdict] = useState<Verdict>("pending");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved === "approved" || saved === "challenged") setVerdict(saved);
    } catch {
      /* Keep the demo usable when browser storage is unavailable. */
    }
    setReady(true);
  }, []);
  function save(value: Verdict) {
    setVerdict(value);
    try {
      sessionStorage.setItem(storageKey, value);
    } catch {
      /* In-memory state still works. */
    }
  }
  return (
    <ReviewContext.Provider value={{ ready, verdict, save }}>
      {children}
    </ReviewContext.Provider>
  );
}
function useReview() {
  const review = useContext(ReviewContext);
  if (!review) throw new Error("Demo review needs its circle context.");
  return review;
}
export function DemoReviewStatus() {
  const { verdict } = useReview();
  if (verdict === "approved")
    return (
      <Badge variant="success">
        <BadgeCheck data-icon="inline-start" /> Verified
      </Badge>
    );
  if (verdict === "challenged")
    return <Badge variant="destructive">Challenged</Badge>;
  return <Badge variant="secondary">2/3 approvals</Badge>;
}
export function DemoReviewLink({ href }: { href: string }) {
  const { verdict } = useReview();
  return (
    <Link href={href} className="demo-action">
      {verdict === "pending" ? "Review proof" : "View your review"}{" "}
      <span aria-hidden="true">→</span>
    </Link>
  );
}
export function DemoReviewControls() {
  const { ready, verdict, save } = useReview();
  return (
    <section className="demo-review-box" aria-label="Try a proof review">
      <h2 className="font-semibold">Review as Tess</h2>
      <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
        {verdict === "pending"
          ? "June and Eli approved. Your vote decides whether Sam’s task is verified."
          : verdict === "approved"
            ? "You approved the proof. Sam’s physics task is now verified."
            : "You challenged the proof. Sam’s physics task needs another attempt."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {verdict === "pending" ? (
          <>
            <Button disabled={!ready} onClick={() => save("approved")}>
              <Check data-icon="inline-start" />
              Approve proof
            </Button>
            <Button
              disabled={!ready}
              variant="outline"
              onClick={() => save("challenged")}
            >
              Challenge proof
            </Button>
          </>
        ) : (
          <Button
            disabled={!ready}
            variant="outline"
            onClick={() => save("pending")}
          >
            <RotateCcw data-icon="inline-start" />
            Reset demo review
          </Button>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Your review stays in this tab.
      </p>
    </section>
  );
}
