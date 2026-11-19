import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { BellSlot } from "@/components/layout/bell-slot";
import { ScreenTimeReminder } from "@/components/layout/screen-time-reminder";
import { SocialProvider } from "@/components/social/social-provider";
import { StreakCelebrationHost } from "@/components/streaks/streak-celebration";
import { TimeZoneProvider } from "@/components/time-zone-provider";
import { listMyCircles } from "@/lib/circles";
import { getPrisma } from "@/lib/prisma";
import {
  listRecurringTasks,
  scheduleRecurringTasks,
} from "@/lib/recurring-tasks";
import {
  getPageSession,
  getRequestMembership,
  requirePageMembership,
} from "@/lib/request";
import { latestScreenTimeWeek } from "@/lib/screen-time";
import {
  countProofsAwaitingVerdict,
  socialTaskInclude,
  toSocialTask,
} from "@/lib/social-data";
import { isSuperAdmin } from "@/lib/super-admin";
import { currentTaskFilter } from "@/lib/task-policy";
import { dateKey, dayStart, requireDateKey, shiftDateKey } from "@/lib/time";

export async function DashboardShell({
  children,
  allowWithoutCircle = false,
}: {
  children: React.ReactNode;
  allowWithoutCircle?: boolean;
}) {
  const session = await getPageSession();
  if (!session)
    return <div className="min-h-full bg-background">{children}</div>;
  const context = allowWithoutCircle
    ? await getRequestMembership(await headers())
    : await requirePageMembership();
  if (!context)
    return (
      <div className="flex h-dvh min-h-0 flex-col">
        <header className="flex items-center gap-3 border-b px-5 py-3">
          <Link href="/circles" className="social-wordmark">
            <span className="brand-symbol">p.</span> Pickle Balls
          </Link>
          <Link
            href="/circles"
            className="ml-auto text-sm text-muted-foreground"
          >
            Back to circles
          </Link>
        </header>
        <main id="main" className="min-h-0 flex-1">
          {children}
        </main>
      </div>
    );
  const { membership } = context;
  const now = new Date();
  const screenTimeWeek = latestScreenTimeWeek(membership.circle.timeZone, now);
  const day = dateKey(membership.circle.timeZone);
  // Today's repeating tasks appear the moment anyone in the circle looks.
  // The hourly job covers everyone else, so a failure here only delays them.
  await scheduleRecurringTasks(
    membership.circleId,
    now,
    membership.circle.timeZone,
  ).catch((error) => console.warn("Repeating tasks were not scheduled", error));
  const [
    memberships,
    tasks,
    recurringTasks,
    pendingVerdicts,
    superAdmin,
    screenTimeSubmission,
    memberCount,
  ] = await Promise.all([
    listMyCircles(session.user.id),
    getPrisma().commitment.findMany({
      where: {
        userId: session.user.id,
        circleId: membership.circleId,
        ...currentTaskFilter(),
      },
      orderBy: { createdAt: "asc" },
      include: socialTaskInclude,
    }),
    listRecurringTasks(session.user.id, membership.circleId),
    countProofsAwaitingVerdict(membership.circleId, session.user.id),
    isSuperAdmin(session.user.id),
    getPrisma().screenTimeSubmission.findUnique({
      where: {
        userId_circleId_weekStart: {
          userId: session.user.id,
          circleId: membership.circleId,
          weekStart: requireDateKey(screenTimeWeek),
        },
      },
      select: { id: true },
    }),
    getPrisma().membership.count({ where: { circleId: membership.circleId } }),
  ]);
  const { id, name, image, initials } = membership.user;
  return (
    <TimeZoneProvider timeZone={membership.circle.timeZone}>
      <SocialProvider
        key={`${id}:${membership.circleId}`}
        viewer={{ id, name, image, initials }}
        circleId={membership.circleId}
        day={day}
        tasks={tasks.map(toSocialTask)}
        recurringTasks={recurringTasks}
        solo={memberCount === 1}
        owner={membership.role === "OWNER"}
      >
        <AppShell
          circles={memberships.map(({ circle, role }) => ({
            id: circle.id,
            name: circle.name,
            role,
          }))}
          pendingVerdicts={pendingVerdicts}
          superAdmin={superAdmin}
          screenTimeReminder={
            <ScreenTimeReminder
              key={`${id}:${membership.circleId}`}
              weekStart={screenTimeWeek}
              submitted={Boolean(screenTimeSubmission)}
              serverTime={now.getTime()}
              nextWeekAt={dayStart(
                shiftDateKey(screenTimeWeek, 14),
                membership.circle.timeZone,
              ).getTime()}
            />
          }
          bell={
            <Suspense fallback={null}>
              <BellSlot circleId={membership.circleId} userId={id} />
            </Suspense>
          }
        >
          {children}
        </AppShell>
        <StreakCelebrationHost />
      </SocialProvider>
    </TimeZoneProvider>
  );
}
