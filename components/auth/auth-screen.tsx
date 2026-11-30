import { ArrowLeft, Check, LockKeyhole } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { GithubMark } from "@/components/github-mark";
import { sourceRepositoryUrl } from "@/lib/source-code";

export function AuthScreen({ children }: { children: ReactNode }) {
  return (
    <main className="public-brand auth-layout">
      <section className="auth-intro">
        <Link href="/" className="social-wordmark w-fit">
          <span className="brand-symbol" aria-hidden="true">
            p.
          </span>{" "}
          Pickle Balls
        </Link>
        <div className="auth-intro-copy">
          <p className="landing-eyebrow">
            YOUR TASKS. YOUR HABITS. YOUR PEOPLE.
          </p>
          <h1>
            Make progress.
            <br />
            <span>Together.</span>
          </h1>
          <p>
            A place for your plans and the people who help you follow through.
          </p>
          <div className="hidden flex-col gap-4 pt-8 lg:flex">
            {[
              "Make a plan for today.",
              "Build habits, one day at a time.",
              "Share the progress and the good stuff.",
            ].map((text) => (
              <p key={text} className="flex items-center gap-3 text-sm">
                <Check className="size-4 text-primary" aria-hidden="true" />
                {text}
              </p>
            ))}
          </div>
        </div>
        <p className="hidden items-center gap-2 text-xs text-muted-foreground lg:flex">
          <LockKeyhole className="size-3" aria-hidden="true" /> Your circle is
          invite-only.
        </p>
      </section>
      <section className="auth-form" aria-label="Continue to Pickle Balls">
        <div className="auth-form-panel">
          {children}
          <div className="auth-form-footer">
            <Link href="/" className="flex items-center gap-1.5">
              <ArrowLeft className="size-3" aria-hidden="true" /> Back to home
            </Link>
            <span className="flex items-center gap-4">
              <Link href="/privacy">Privacy</Link>
              <a
                href={sourceRepositoryUrl}
                className="flex items-center gap-1.5"
              >
                <GithubMark className="size-3" /> GitHub
              </a>
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
