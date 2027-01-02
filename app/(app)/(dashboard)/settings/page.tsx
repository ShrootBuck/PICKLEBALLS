import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Palette,
  ScrollText,
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { CircleSettings } from "@/components/circles/circle-settings";
import { GithubMark } from "@/components/github-mark";
import { WebVersion } from "@/components/layout/app-refresh-provider";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationPreferences } from "@/components/notifications/notification-preferences";
import { PushToggle } from "@/components/notifications/push-toggle";
import { AccountSettings } from "@/components/settings/account-settings";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { appleSignInEnabled, auth, googleSignInEnabled } from "@/lib/auth";
import { requirePageMembership } from "@/lib/request";
import { sourceRepositoryUrl } from "@/lib/source-code";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ account?: string; error?: string }>;
}) {
  const { session, membership } = await requirePageMembership();
  const accounts = await auth.api.listUserAccounts({
    headers: await headers(),
  });
  const query = await searchParams;
  return (
    <>
      <PageHeader title="Settings" />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          <a href="#circle">
            <UserRound className="size-4" />
            Circle settings
          </a>
          <a href="#appearance">
            <Palette className="size-4" />
            Appearance
          </a>
          <a href="#notifications">
            <Bell className="size-4" />
            Notifications
          </a>
          <Link href="/safety">Safety &amp; moderation</Link>
          <a href="#account">
            <UserRound className="size-4" />
            Account & circles
          </a>
        </nav>
        <div className="settings-content">
          <section
            id="circle"
            aria-label="Circle settings"
            className="settings-section"
          >
            <CircleSettings
              circle={membership.circle}
              owner={membership.role === "OWNER"}
            />
          </section>
          <section
            id="appearance"
            aria-label="Appearance"
            className="settings-section"
          >
            <AppearanceSettings />
          </section>
          <section
            id="notifications"
            aria-label="Notifications"
            className="settings-section"
          >
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Notifications</h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                <PushToggle inset={false} />
                <NotificationPreferences />
              </CardContent>
            </Card>
          </section>
          <section
            id="account"
            aria-label="Account and circles"
            className="settings-section"
          >
            <AccountSettings
              userId={session.user.id}
              linkedProviders={accounts.map((account) => account.providerId)}
              appleEnabled={appleSignInEnabled}
              googleEnabled={googleSignInEnabled}
              accountError={
                query.account === "error" ? (query.error ?? "oauth") : undefined
              }
            />
          </section>
          <div className="flex max-w-2xl flex-wrap gap-2">
            <Link
              href="/changelog"
              className={buttonVariants({ variant: "ghost" })}
            >
              <ScrollText data-icon="inline-start" />
              What's new
              <ArrowRight data-icon="inline-end" />
            </Link>
            <a
              href={sourceRepositoryUrl}
              className={buttonVariants({ variant: "ghost" })}
            >
              <GithubMark data-icon="inline-start" />
              Source on GitHub
              <ArrowUpRight data-icon="inline-end" />
            </a>
          </div>
          <WebVersion />
        </div>
      </div>
    </>
  );
}
