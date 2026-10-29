"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import {
  openSupportChat,
  useSupportStatus,
} from "@/lib/posthog-support-client";

export function PostHogSupport({ signedIn }: { signedIn: boolean }) {
  const status = useSupportStatus();
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <PageHeader
        title="Help & feedback"
        description="Got a question, found a bug, or have an idea? Talk to us."
      />
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessageCircle />
          </EmptyMedia>
          <EmptyTitle>
            {status === "ready"
              ? "Let's talk"
              : status === "loading"
                ? "Connecting to support"
                : "Support chat couldn't load"}
          </EmptyTitle>
          <EmptyDescription>
            {status === "ready"
              ? "Send a message, check your replies, or pick up a previous conversation."
              : status === "loading"
                ? "Your conversations will be ready in a moment."
                : "Refresh and try again. If you use a content blocker, allow support chat on this site."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent aria-live="polite">
          {status === "ready" && (
            <Button size="lg" onClick={openSupportChat}>
              <MessageCircle data-icon="inline-start" /> Contact support
            </Button>
          )}
          {status === "loading" && <Spinner />}
          {status === "unavailable" && (
            <Button onClick={() => window.location.reload()}>Try again</Button>
          )}
          {signedIn ? (
            <p>Your conversations follow your account across devices.</p>
          ) : (
            <p>
              <Link href="/sign-in" className="underline underline-offset-4">
                Sign in
              </Link>{" "}
              to keep your conversations across devices, or chat as a guest.
            </p>
          )}
        </EmptyContent>
      </Empty>
    </section>
  );
}
