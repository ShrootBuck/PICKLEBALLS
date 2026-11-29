import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Smartphone,
  Trophy,
  Upload,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleDestination } from "@/components/circles/circle-destination";
import { PageHeader, PageSection } from "@/components/layout/page-header";
import { ScreenTimeUpload } from "@/components/screen-time/upload";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { visibility } from "@/lib/moderation";
import { memberHref } from "@/lib/navigation";
import { getPrisma } from "@/lib/prisma";
import { requirePageMembership } from "@/lib/request";
import {
  formatScreenTime,
  isScreenTimeWeek,
  latestScreenTimeWeek,
  parseTopApps,
  rankScreenTime,
  screenTimeWeekLabel,
} from "@/lib/screen-time";
import { requireDateKey, shiftDateKey } from "@/lib/time";

export const metadata: Metadata = { title: "Screen Time" };

export default async function ScreenTimePage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; circle?: string }>;
}) {
  const { session, membership } = await requirePageMembership();
  const params = await searchParams;
  const latest = latestScreenTimeWeek(membership.circle.timeZone);
  const week =
    typeof params.week === "string" && isScreenTimeWeek(params.week, latest)
      ? params.week
      : latest;
  const href = (start: string) => `/screen-time?week=${start}`;
  const prisma = getPrisma();
  if (
    typeof params.circle === "string" &&
    params.circle !== membership.circleId
  ) {
    const destination = await prisma.membership.findUnique({
      where: {
        userId_circleId: { userId: session.user.id, circleId: params.circle },
      },
      select: { circleId: true },
    });
    if (!destination) notFound();
    return (
      <CircleDestination
        circleId={destination.circleId}
        destination={href(week)}
      />
    );
  }
  const circleId = membership.circleId;
  const previous = shiftDateKey(week, -7);
  const hidden = await visibility(session.user.id, circleId);
  const [members, submissions, history] = await Promise.all([
    prisma.membership.findMany({
      where: { circleId, userId: { notIn: hidden.users } },
      select: {
        userId: true,
        user: { select: { name: true, image: true, initials: true } },
      },
    }),
    prisma.screenTimeSubmission.findMany({
      where: {
        circleId,
        id: { notIn: hidden.ids("screen-time") },
        weekStart: { in: [requireDateKey(week), requireDateKey(previous)] },
      },
      include: { reading: true },
    }),
    prisma.screenTimeSubmission.findMany({
      where: {
        userId: session.user.id,
        circleId,
        weekStart: {
          gte: requireDateKey(shiftDateKey(latest, -77)),
          lte: requireDateKey(latest),
        },
      },
      include: { reading: true },
      orderBy: { weekStart: "desc" },
    }),
  ]);
  const byWeek = (userId: string, start: string) =>
    submissions.find(
      (row) =>
        row.userId === userId &&
        row.weekStart.toISOString().slice(0, 10) === start,
    )?.reading;
  const standings = rankScreenTime(
    members.map((member) => {
      const current = byWeek(member.userId, week);
      return {
        userId: member.userId,
        name: member.user.name,
        dailyAverageMinutes: current?.dailyAverageMinutes ?? null,
        previousDailyAverageMinutes:
          byWeek(member.userId, previous)?.dailyAverageMinutes ?? null,
        mediaId: current?.mediaId ?? null,
        topApps: parseTopApps(current?.topApps),
      };
    }),
  );
  const submitted = standings.filter((row) => row.rank !== null).length;
  const bestImprovement = Math.max(
    0,
    ...standings.map((row) => row.improvement ?? 0),
  );
  const ownAverage = byWeek(session.user.id, week)?.dailyAverageMinutes ?? null;
  const latestSubmission = history.find(
    (row) => row.weekStart.toISOString().slice(0, 10) === latest,
  );
  return (
    <>
      <PageHeader
        title="Screen time"
        description="Your circle’s weekly iPhone screen time, lowest daily average first."
        actions={
          week === latest ? (
            <a
              href="#upload"
              className={buttonVariants({
                variant: ownAverage === null ? "default" : "outline",
              })}
            >
              <Upload data-icon="inline-start" />
              {ownAverage === null ? "Upload your week" : "Update screenshot"}
            </a>
          ) : (
            <Link
              href={href(latest)}
              className={buttonVariants({ variant: "outline" })}
            >
              <Smartphone data-icon="inline-start" /> Latest week
            </Link>
          )
        }
      />
      <div className="screen-time-layout">
        <div className="screen-time-leaderboard">
          <nav
            aria-label="Screen time weeks"
            className="flex items-center justify-between gap-3 border-b pb-3"
          >
            <Link
              href={href(previous)}
              className={buttonVariants({
                variant: "outline",
                size: "icon-sm",
              })}
              aria-label="Previous week"
            >
              <ChevronLeft />
            </Link>
            <div className="text-center">
              <h2 className="text-sm font-semibold">
                {screenTimeWeekLabel(week)}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {submitted} of {members.length} submitted
              </p>
            </div>
            {week < latest ? (
              <Link
                href={href(shiftDateKey(week, 7))}
                className={buttonVariants({
                  variant: "outline",
                  size: "icon-sm",
                })}
                aria-label="Next week"
              >
                <ChevronRight />
              </Link>
            ) : (
              <span className="size-8" />
            )}
          </nav>
          <section aria-label="Weekly leaderboard" className="flex flex-col">
            {standings.map((row) => {
              const person = members.find(
                (member) => member.userId === row.userId,
              )?.user;
              const topAppsLabel = row.topApps
                .map((app) => `${app.name} ${formatScreenTime(app.minutes)}`)
                .join(" · ");
              return (
                <article
                  key={row.userId}
                  className="screen-time-row"
                  data-mine={row.userId === session.user.id || undefined}
                >
                  <span className="w-6 shrink-0 text-center text-sm tabular-nums text-muted-foreground">
                    {row.rank === 1 ? (
                      <Trophy
                        className="size-5 text-primary"
                        aria-label="First place"
                      />
                    ) : (
                      (row.rank ?? "·")
                    )}
                  </span>
                  <Link
                    href={memberHref(circleId, row.userId)}
                    aria-label={`${row.name}’s profile`}
                  >
                    <Avatar className="size-11">
                      <AvatarImage
                        userId={row.userId}
                        src={person?.image ?? undefined}
                        alt=""
                      />
                      <AvatarFallback>
                        {person?.initials ?? "PB"}
                      </AvatarFallback>
                    </Avatar>
                  </Link>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link
                        href={memberHref(circleId, row.userId)}
                        className="text-sm font-medium"
                      >
                        {row.name}
                        {row.userId === session.user.id ? " (you)" : ""}
                      </Link>
                      {bestImprovement > 0 &&
                        row.improvement === bestImprovement && (
                          <Badge variant="secondary">Most improved</Badge>
                        )}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.improvement === null
                        ? "No previous week to compare"
                        : row.improvement === 0
                          ? "Same as last week"
                          : `${formatScreenTime(Math.abs(row.improvement))}/day ${row.improvement > 0 ? "less" : "more"} than last week`}
                    </p>
                    {topAppsLabel && (
                      <p
                        className="mt-1 truncate text-xs text-muted-foreground"
                        title={topAppsLabel}
                      >
                        {topAppsLabel}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <p className="text-sm font-medium tabular-nums">
                      {row.dailyAverageMinutes === null
                        ? "Not submitted"
                        : formatScreenTime(row.dailyAverageMinutes)}
                    </p>
                    {row.mediaId ? (
                      <a
                        href={`/api/media/${row.mediaId}`}
                        target="_blank"
                        rel="noreferrer"
                        className={buttonVariants({
                          variant: "ghost",
                          size: "icon-sm",
                          className: "text-muted-foreground",
                        })}
                        aria-label={`View ${row.name}’s screenshot`}
                        title="View screenshot"
                      >
                        <ImageIcon />
                      </a>
                    ) : (
                      row.userId === session.user.id &&
                      week === latest && (
                        <Link
                          href="#upload"
                          className={buttonVariants({
                            variant: "outline",
                            size: "xs",
                            className: "ml-1",
                          })}
                        >
                          Add yours
                        </Link>
                      )
                    )}
                  </div>
                </article>
              );
            })}
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              Equal times share a rank. Missing submissions stay unranked.
            </p>
          </section>
        </div>
        <div className="screen-time-sidebar">
          {week === latest ? (
            <ScreenTimeUpload
              key={`${circleId}:${week}`}
              userId={session.user.id}
              weekStart={week}
              circleId={circleId}
              submittedAverage={ownAverage}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>This week is archived</CardTitle>
                <CardDescription>
                  Submissions open each Sunday for the week that just ended.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href={href(latest)}
                  className={buttonVariants({ variant: "outline" })}
                >
                  <Smartphone data-icon="inline-start" />
                  {latestSubmission ? "View latest week" : "Upload latest week"}
                </Link>
              </CardContent>
            </Card>
          )}
          <PageSection title="Your last 12 weeks">
            {Array.from({ length: 12 }, (_, index) => {
              const start = shiftDateKey(latest, -7 * index);
              const entry = history.find(
                (row) => row.weekStart.toISOString().slice(0, 10) === start,
              );
              return (
                <Link
                  key={start}
                  href={href(start)}
                  aria-current={start === week ? "page" : undefined}
                  className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-muted/60 aria-[current]:bg-muted/60"
                >
                  <span className="text-muted-foreground">
                    {screenTimeWeekLabel(start)}
                  </span>
                  <span
                    className={
                      entry
                        ? "font-medium tabular-nums"
                        : "text-muted-foreground"
                    }
                  >
                    {entry
                      ? formatScreenTime(entry.reading.dailyAverageMinutes)
                      : "Not submitted"}
                  </span>
                </Link>
              );
            })}
          </PageSection>
        </div>
      </div>
    </>
  );
}
