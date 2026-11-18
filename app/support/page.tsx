import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Support" };

export default function SupportPage() {
  return (
    <main className="public-brand mx-auto flex max-w-xl flex-col gap-6 px-6 py-16">
      <Link href="/" className="social-wordmark w-fit">
        <span className="brand-symbol" aria-hidden="true">
          p.
        </span>{" "}
        Pickle Balls
      </Link>
      <h1 className="text-4xl font-semibold">Support</h1>
      <p>
        For help with your account, a circle, or a safety concern, email Zayd
        Krunz. Include the screen where the problem happened and what you
        expected to see.
      </p>
      <a
        className="w-fit underline underline-offset-4"
        href="mailto:zayd@zaydkrunz.com"
      >
        zayd@zaydkrunz.com
      </a>
      <Link className="w-fit underline underline-offset-4" href="/privacy">
        Privacy policy and account deletion
      </Link>
    </main>
  );
}
