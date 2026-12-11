import { ArrowRight, CheckCheck, Users } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Feed } from "@/components/social/feed";
import { FeedAd } from "@/components/social/feed-ad";
import { FeedPrompt } from "@/components/social/feed-prompt";
import { buttonVariants } from "@/components/ui/button";
import { requirePageMembership } from "@/lib/request";
import { countProofsAwaitingVerdict, getFeedPage } from "@/lib/social-data";

export const metadata: Metadata = { title: "Feed" };

export default async function FeedPage() {
  const { session, membership } = await requirePageMembership();
  const nonce = (await headers()).get("x-publisher-nonce");
  const context = { viewerId: session.user.id, circleId: membership.circleId };
  const [feed, verdicts] = await Promise.all([
    getFeedPage({ ...context, timelineOnly: true }),
    countProofsAwaitingVerdict(membership.circleId, session.user.id),
  ]);
  return (
    <>
      <header className="feed-page-header">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="page-title">Feed</h1>
          <p className="text-sm text-muted-foreground">
            {membership.circle.name}
          </p>
        </div>
        <Link
          href="/squad?view=members"
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <Users data-icon="inline-start" />
          <span className="hidden sm:inline">Your circle</span>
          <span className="sr-only sm:hidden">View circle members</span>
        </Link>
      </header>
      <FeedPrompt />
      {verdicts > 0 && (
        <Link href="/squad" className="feed-review-banner">
          <CheckCheck className="size-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <strong className="font-semibold">
              {verdicts} {verdicts === 1 ? "post is" : "posts are"} waiting for
              your verdict
            </strong>
            <span className="block text-xs text-muted-foreground">
              They stay out of the feed until you review them.
            </span>
          </span>
          <ArrowRight className="size-4 shrink-0" />
        </Link>
      )}
      <Feed
        initial={feed}
        timelineOnly
        webAds={
          Boolean(nonce) || process.env.PB_TEST_DATABASE === "disposable-docker"
        }
        ad={nonce ? <FeedAd key="feed-ad" nonce={nonce} /> : null}
      />
    </>
  );
}
