import type { Metadata } from "next";
import Link from "next/link";
import {
  deliveryPrivacy,
  moderationPrivacy,
  observePrivacy,
  screenTimeSharing,
} from "@/lib/privacy-disclosures";
import { sourceRepositoryUrl } from "@/lib/source-code";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "How Pickle Balls uses account information and the content you share.",
};

export default function PrivacyPage() {
  return (
    <main className="public-brand mx-auto flex max-w-3xl flex-col gap-8 px-6 py-10 sm:py-16">
      <Link href="/" className="social-wordmark w-fit">
        <span className="brand-symbol" aria-hidden="true">
          p.
        </span>{" "}
        Pickle Balls
      </Link>
      <header className="flex flex-col gap-3">
        <p className="landing-eyebrow">Your information</p>
        <h1 className="text-4xl font-semibold tracking-tight">
          Privacy policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Updated December 10, 2026
        </p>
        <p>
          Pickle Balls is a project operated by Zayd Krunz. This page explains
          the information the app uses to provide shared tasks, habits, circles,
          and conversations.
        </p>
      </header>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Signing in</h2>
        <p>
          Apple lets you share your name and either your email or a private
          relay address. When you sign in with Google or Discord, we receive
          your provider account ID, name, email address and verification status,
          and profile photo. Discord may also provide your username. We store
          this information to identify your account, show your profile, and let
          you return to your circles. We do not receive your provider password.
        </p>
        <p>
          Google sign-in requests only basic profile and email access. It does
          not grant access to Gmail messages, Google Drive files, or your
          contacts. Provider tokens are stored on the server, with access and
          refresh tokens encrypted. Connecting another sign-in method attaches
          it to your existing Pickle Balls account.
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">What you share</h2>
        <p>
          The app stores the content you create or upload, including tasks,
          proof, posts, comments, habits, Screen Time reports, reactions, and
          files. Circle content and your profile are shown to the people who can
          access that circle. We retain historical conversations under the
          account-deletion controls below. People who can view content may copy
          or save it.
        </p>
        <p>
          Your sign-in email is used for account identity and linking. It is not
          displayed as part of your public profile to circle members.
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">
          Services that help run the app
        </h2>
        <p>
          Hosting, storage, and network services process information needed to
          deliver and protect the app, including uploaded files, IP addresses,
          browser details, and operational logs. Your sign-in provider processes
          your sign-in under its own privacy policy, and profile photos may be
          loaded from the provider.
        </p>
        <p>{screenTimeSharing}</p>
        <p>{deliveryPrivacy}</p>
        <p>{observePrivacy}</p>
        <p>{moderationPrivacy}</p>
        <p>
          We use account information to operate the app, authenticate users, and
          prevent abuse. We do not sell provider account data or use it for
          advertising.
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Cookies and device storage</h2>
        <p>
          Cookies keep you signed in, protect sign-in requests, and remember
          your active circle. Browser storage also keeps preferences and local
          app state. Signing out ends that browser's app session. Disabling
          cookies may prevent sign-in.
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Advertising on the website</h2>
        <p>
          The homepage, changelog, and signed-in circle feed can show Google
          AdSense ads. Google and its advertising partners may collect your IP
          address, browser and device details, and ad interactions. They may use
          cookies to serve and measure ads, including ads personalized using
          visits to this and other sites. Google’s ad code runs on pages that
          show ads and may use page content to select them. Pickle Balls does
          not send your profile, circle ID, or post text as ad targeting
          parameters.
        </p>
        <p>
          On the website, Adsterra also supplies banners on the homepage and
          changelog, and ads between feed posts. Loading an ad shares your IP
          address and browser details with the ad provider. Ads load in isolated
          frames. The native iOS app is ad-free.
        </p>
        <p>
          Manage personalized ads in{" "}
          <a className="underline" href="https://myadcenter.google.com/">
            My Ad Center
          </a>{" "}
          or manage participating vendors through{" "}
          <a className="underline" href="https://optout.aboutads.info/">
            YourAdChoices
          </a>
          . Google explains how it uses information from partner sites in its{" "}
          <a
            className="underline"
            href="https://policies.google.com/technologies/partner-sites"
          >
            advertising privacy information
          </a>
          .
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Your choices and deletion</h2>
        <p>
          You can delete your own content using its available controls and leave
          circles from the Circles page. Account settings lets you permanently
          delete your account after transferring or deleting circles you own.
          This removes your profile, connected sign-ins, sessions, and personal
          content; uploaded files are queued for deletion. Shared plans and
          review decisions may remain attributed to Deleted member, with your
          personal review text removed.
        </p>
        <p>
          We retain account and app content while it is needed to provide the
          service or until it is deleted. Operational logs and backups may
          retain earlier copies until they are rotated. Deleting content cannot
          remove copies other people have saved.
        </p>
        <p>
          You can also revoke Pickle Balls access in your provider account
          settings. Revoking provider access does not by itself delete your
          Pickle Balls account or end an already active app session. Use the
          app's sign-out or account-deletion controls for those actions.
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Questions</h2>
        <p>
          For privacy questions or help with your information, contact{" "}
          <a
            href="mailto:zayd@zaydkrunz.com"
            className="underline underline-offset-4"
          >
            zayd@zaydkrunz.com
          </a>
          . Updates to these practices will be reflected on this page.
        </p>
        <p>
          Pickle Balls is open source, so you can read the code that handles
          your information{" "}
          <a
            href={sourceRepositoryUrl}
            className="underline underline-offset-4"
          >
            on GitHub
          </a>
          .
        </p>
      </section>
      <Link href="/" className="w-fit text-sm underline underline-offset-4">
        Back to home
      </Link>
    </main>
  );
}
