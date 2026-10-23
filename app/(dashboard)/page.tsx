import { CheckCheck, Mountain, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LandingPage } from "@/components/landing/landing-page";
import { MoodLauncher } from "@/components/mood/mood-launcher";
import { StreakToday } from "@/components/streaks/streak-today";
import {
  type AttentionItem,
  AttentionList,
} from "@/components/today/attention-list";
import { TodaySummary } from "@/components/today/today-summary";
import { TodayTasks } from "@/components/today/today-tasks";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { countBucketVotesAwaiting } from "@/lib/bucket-list-data";
import { getPrisma } from "@/lib/prisma";
import { getPageSession, requirePageMembership } from "@/lib/request";
import { latestScreenTimeWeek, screenTimeWeekLabel } from "@/lib/screen-time";
import { countProofsAwaitingVerdict } from "@/lib/social-data";
import { getStreaksNeedingLog } from "@/lib/streaks";
import {
  dateKey,
  formatDayLong,
  formatHistoryTime,
  requireDateKey,
} from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const session = await getPageSession();
  return session
    ? { title: "Today" }
    : {
        title: { absolute: "Pickle Balls · Make progress. Together." },
        alternates: { canonical: "/" },
      };
}

function greeting(now: Date, timeZone: string) {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string; joined?: string }>;
}) {
  const session = await getPageSession();
  if (!session) return <LandingPage />;
  const { membership } = await requirePageMembership();
  const userId = session.user.id;
  const circleId = membership.circleId;
  const day = dateKey(membership.circle.timeZone);
  const screenWeek = latestScreenTimeWeek(membership.circle.timeZone);
  const prisma = getPrisma();
  const [latest, streaks, verdicts, votes, screenTime] = await Promise.all([
    prisma.checkInUpdate.findFirst({
      where: {
        userId,
        circleId,
        day: requireDateKey(day),
        valence: { not: null },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { valence: true, createdAt: true },
    }),
    getStreaksNeedingLog(circleId, userId),
    countProofsAwaitingVerdict(circleId, userId),
    countBucketVotesAwaiting(circleId, userId),
    prisma.screenTimeSubmission.findUnique({
      where: {
        userId_circleId_weekStart: {
          userId,
          circleId,
          weekStart: requireDateKey(screenWeek),
        },
      },
      select: { id: true },
    }),
  ]);
  const { focus, joined } = await searchParams;
  const attention: AttentionItem[] = [];
  if (verdicts > 0)
    attention.push({
      key: "verdicts",
      href: "/squad",
      icon: CheckCheck,
      title: `${verdicts} ${verdicts === 1 ? "proof needs" : "proofs need"} your verdict`,
      description: "Approve or challenge their proof.",
    });
  if (votes > 0)
    attention.push({
      key: "votes",
      href: "/bucket-list",
      icon: Mountain,
      title: `${votes} bucket list ${votes === 1 ? "idea is" : "ideas are"} waiting on you`,
      description: "Say whether you’re in, or RSVP to a plan with a date.",
    });
  if (!screenTime)
    attention.push({
      key: "screen-time",
      href: "/screen-time#upload",
      icon: Smartphone,
      title: "Your weekly screen time is missing",
      description: `Your ${screenTimeWeekLabel(screenWeek)} entry is due. In Screen Time, choose Week, go back one week, and screenshot the average.`,
    });

  return (
    <>
      {joined === "1" ? (
        <Alert>
          <AlertTitle>You're in {membership.circle.name}!</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <p>
              Add your first task below, or say hello in the circle chat.
              Explore tasks, habits, and shared progress at your own pace.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                render={<Link href="/messages" />}
                nativeButton={false}
                variant="outline"
              >
                Say hello
              </Button>
              <Button
                render={<Link href="/" replace />}
                nativeButton={false}
                variant="ghost"
              >
                Got it
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
      <TodaySummary
        greeting={greeting(new Date(), membership.circle.timeZone)}
        date={formatDayLong(day).replace(/, \d{4}$/, "")}
      />
      <div className="today-grid">
        <div className="today-column">
          <div className="today-slot">
            <TodayTasks
              focusId={
                typeof focus === "string" && focus.length <= 100
                  ? focus
                  : undefined
              }
            />
          </div>
        </div>
        <div className="today-column today-column-side">
          {attention.length > 0 && <AttentionList items={attention} />}
          {streaks.length > 0 && (
            <div className="today-slot">
              <StreakToday streaks={streaks} />
            </div>
          )}
          <div className="today-slot">
            <MoodLauncher
              latest={
                latest?.valence != null
                  ? {
                      valence: latest.valence,
                      time: formatHistoryTime(
                        latest.createdAt,
                        membership.circle.timeZone,
                      ),
                    }
                  : null
              }
            />
          </div>
        </div>
      </div>
    </>
  );
}
