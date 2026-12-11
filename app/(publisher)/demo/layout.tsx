import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { DemoNav } from "@/components/demo/demo-nav";
import { DemoReviewProvider } from "@/components/demo/demo-review";
import { buttonVariants } from "@/components/ui/button";

import "./demo.css";

export default function DemoLayout({ children }: { children: ReactNode }) {
  return (
    <DemoReviewProvider>
      <div className="public-brand demo-shell">
        <a href="#demo-main" className="skip-link">
          Skip to content
        </a>
        <header className="demo-top">
          <Link
            href="/"
            className="social-wordmark"
            aria-label="Pickle Balls home"
          >
            <span className="brand-symbol" aria-hidden="true">
              p.
            </span>{" "}
            Pickle Balls
          </Link>
          <a
            href="/sign-up"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Start your circle <ArrowUpRight data-icon="inline-end" />
          </a>
        </header>
        <div className="demo-mast">
          <p className="demo-kicker">
            <span className="landing-status-dot" />
            Demo circle · Fictional members
          </p>
          <p className="demo-name">
            The after-school crew<span aria-hidden="true">.</span>
          </p>
          <p className="demo-description">
            Table by the outlets. Bring your homework and whoever has the
            charger.
          </p>
        </div>
        <DemoNav />
        <main id="demo-main">{children}</main>
      </div>
    </DemoReviewProvider>
  );
}
