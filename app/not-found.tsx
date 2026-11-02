import { ArrowLeft, SearchX } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

export default function NotFound() {
  return (
    <main
      id="main"
      className="public-brand flex min-h-full flex-col items-center justify-center gap-8 px-5 py-12"
    >
      <Link href="/" className="social-wordmark">
        <span className="brand-symbol" aria-hidden="true">
          p.
        </span>{" "}
        Pickle Balls
      </Link>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchX />
          </EmptyMedia>
          <EmptyTitle>
            <h1>This page wandered off.</h1>
          </EmptyTitle>
          <EmptyDescription>
            The link may be outdated, or the address may have a typo. Let's get
            you somewhere useful.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">
          <Button nativeButton={false} role="link" render={<Link href="/" />}>
            <ArrowLeft data-icon="inline-start" />
            Back to home
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            role="link"
            render={<Link href="/sign-in" />}
          >
            Sign in
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
