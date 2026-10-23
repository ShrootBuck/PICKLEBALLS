import { ArrowRight, Bell, Palette, ScrollText, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CircleSettings } from "@/components/circles/circle-settings";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationPreferences } from "@/components/notifications/notification-preferences";
import { PushToggle } from "@/components/notifications/push-toggle";
import { AccountSettings } from "@/components/settings/account-settings";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageMembership } from "@/lib/request";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { session, membership } = await requirePageMembership();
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
            <AccountSettings userId={session.user.id} />
          </section>
          <div className="flex max-w-2xl">
            <Link
              href="/changelog"
              className={buttonVariants({ variant: "ghost" })}
            >
              <ScrollText data-icon="inline-start" />
              What's new
              <ArrowRight data-icon="inline-end" />
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
