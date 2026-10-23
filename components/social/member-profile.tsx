import {
  CalendarDays,
  CheckSquare,
  Flame,
  Image,
  MessageCircle,
  Plus,
  Settings,
  Smartphone,
  Trophy,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleDestination } from "@/components/circles/circle-destination";
import { CurrentTaskList } from "@/components/social/current-task-list";
import { Feed } from "@/components/social/feed";
import { ProfileDayPicker } from "@/components/social/profile-day-picker";
import { AddTaskButton, TaskList } from "@/components/social/task-list";
import {
  UserPresence,
  UserPresenceLabel,
} from "@/components/social/user-presence";
import { StreakCard } from "@/components/streaks/streak-card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { newStreakHref } from "@/lib/navigation";
import { getPrisma } from "@/lib/prisma";
import { requirePageMembership } from "@/lib/request";
import {
  formatScreenTime,
  latestScreenTimeWeek,
  screenTimeWeekLabel,
} from "@/lib/screen-time";
import {
  getFeedPage,
  socialTaskInclude,
  toSocialTask,
} from "@/lib/social-data";
import { getMemberStreaks } from "@/lib/streaks";
import { currentTaskFilter } from "@/lib/task-policy";
import {
  dateKey,
  dayStart,
  formatDayShort,
  parseDateKey,
  requireDateKey,
  shiftDateKey,
} from "@/lib/time";

export type ProfileParams = {
  tab?: string;
  day?: string;
  circle?: string;
  focus?: string;
};
export async function MemberProfile({
  userId,
  params,
}: {
  userId?: string;
  params: ProfileParams;
}) {
  const { session, membership } = await requirePageMembership();
  const id = userId ?? session.user.id;
  const mine = id === session.user.id;
  const base = mine ? "/profile" : `/members/${encodeURIComponent(id)}`;
  if (
    typeof params.circle === "string" &&
    params.circle !== membership.circleId
  ) {
    const allowed = await getPrisma().membership.findUnique({
      where: {
        userId_circleId: { userId: session.user.id, circleId: params.circle },
      },
    });
    if (!allowed) notFound();
    const query = new URLSearchParams({ circle: params.circle });
    for (const name of ["tab", "day", "focus"] as const)
      if (typeof params[name] === "string") query.set(name, params[name]);
    return (
      <CircleDestination
        circleId={params.circle}
        destination={`${base}?${query}`}
      />
    );
  }
  const circleId = membership.circleId;
  const subject = await getPrisma().membership.findUnique({
    where: { userId_circleId: { userId: id, circleId } },
    include: { user: true },
  });
  if (!subject) notFound();
  const today = dateKey(membership.circle.timeZone);
  const day =
    typeof params.day === "string" &&
    parseDateKey(params.day) &&
    params.day <= today
      ? params.day
      : today;
  const tab =
    params.tab === "tasks" || params.tab === "streaks" ? params.tab : "posts";
  const monday = shiftDateKey(
    today,
    -((requireDateKey(today).getUTCDay() + 6) % 7),
  );
  const nextMonday = shiftDateKey(monday, 7);
  const screenWeek = latestScreenTimeWeek(membership.circle.timeZone);
  const [feed, tasks, weeklyTasks, verdicts, screenTime] = await Promise.all([
    tab === "posts"
      ? getFeedPage({ viewerId: session.user.id, circleId, memberId: id })
      : null,
    tab === "tasks"
      ? getPrisma().commitment.findMany({
          where: {
            userId: id,
            circleId,
            ...(day === today
              ? currentTaskFilter()
              : { day: requireDateKey(day) }),
          },
          orderBy: { createdAt: "asc" },
          include: socialTaskInclude,
        })
      : [],
    getPrisma().commitment.findMany({
      where: {
        userId: id,
        circleId,
        day: { gte: requireDateKey(monday), lt: requireDateKey(nextMonday) },
      },
      include: socialTaskInclude,
    }),
    getPrisma().taskProofReview.count({
      where: {
        reviewerId: id,
        circleId,
        createdAt: {
          gte: dayStart(monday, membership.circle.timeZone),
          lt: dayStart(nextMonday, membership.circle.timeZone),
        },
      },
    }),
    getPrisma().screenTimeSubmission.findUnique({
      where: {
        userId_circleId_weekStart: {
          userId: id,
          circleId,
          weekStart: requireDateKey(screenWeek),
        },
      },
      select: { reading: { select: { dailyAverageMinutes: true } } },
    }),
  ]);
  const streaks =
    tab === "streaks"
      ? await getMemberStreaks(circleId, id, session.user.id)
      : null;
  const stats = weeklyTasks.map(toSocialTask);
  const profileQuery = new URLSearchParams({ circle: circleId, day });
  const taskQuery = new URLSearchParams({
    circle: circleId,
    tab: "tasks",
    day,
  });
  const streakQuery = new URLSearchParams({ circle: circleId, tab: "streaks" });
  return (
    <>
      <header className="profile-heading">
        <Avatar className="size-20 md:size-24">
          <AvatarImage
            userId={subject.user.id}
            src={subject.user.image ?? undefined}
            alt=""
          />
          <AvatarFallback>{subject.user.initials}</AvatarFallback>
          <UserPresence userId={subject.user.id} large />
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h1 className="page-title">{subject.user.name}</h1>
          <p className="text-sm text-muted-foreground">
            <UserPresenceLabel userId={subject.user.id} />
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span>{membership.circle.name}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" />
              Joined{" "}
              {formatDayShort(
                dateKey(membership.circle.timeZone, subject.createdAt),
              )}
            </span>
          </p>
        </div>
        {!mine && (
          <Link
            href={`/messages?to=${encodeURIComponent(id)}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <MessageCircle data-icon="inline-start" /> Message
          </Link>
        )}
        {mine && (
          <Link
            href="/settings"
            aria-label="Profile settings"
            className={buttonVariants({ variant: "outline", size: "icon" })}
          >
            <Settings />
          </Link>
        )}
      </header>
      <section aria-labelledby="profile-week" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 id="profile-week" className="text-sm font-semibold">
            This week
          </h2>
          <span className="text-xs text-muted-foreground">
            Since {formatDayShort(monday)} ·{" "}
            {membership.circle.timeZone.replaceAll("_", " ")}
          </span>
        </div>
        <div className="profile-stats">
          {[
            {
              label: "Tasks verified",
              value: stats.filter((t) => t.status === "VERIFIED").length,
            },
            {
              label: "Tasks missed",
              value: stats.filter((t) => t.status === "MISSED").length,
            },
            { label: "Verdicts given", value: verdicts },
          ].map((stat) => (
            <div key={stat.label}>
              <p className="profile-stat-number">{stat.value}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {stat.label}
              </p>
            </div>
          ))}
          <Link href={`/screen-time?week=${screenWeek}`}>
            <p className="profile-stat-number">
              {screenTime
                ? formatScreenTime(screenTime.reading.dailyAverageMinutes)
                : "None"}
            </p>
            <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
              <Smartphone className="size-3" />
              {screenTime ? "Screen time / day" : "No screen time"}
            </p>
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">
          Screen time covers {screenTimeWeekLabel(screenWeek)}, the latest
          completed week.
        </p>
      </section>
      <nav className="line-tabs" aria-label="Profile sections">
        <Link
          className="line-tab"
          href={`${base}?${profileQuery}`}
          aria-current={tab === "posts" ? "page" : undefined}
        >
          <Image className="size-4" />
          Posts
        </Link>
        <Link
          className="line-tab"
          href={`${base}?${taskQuery}`}
          aria-current={tab === "tasks" ? "page" : undefined}
        >
          <CheckSquare className="size-4" />
          Tasks
        </Link>
        <Link
          className="line-tab"
          href={`${base}?${streakQuery}`}
          aria-current={tab === "streaks" ? "page" : undefined}
        >
          <Flame className="size-4" />
          Streaks
        </Link>
      </nav>
      {tab === "posts" && feed ? (
        <Feed key={`${id}:posts`} memberId={id} initial={feed} />
      ) : tab === "streaks" && streaks ? (
        <>
          {streaks.active.length ? (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              {streaks.active.map((view) => (
                <StreakCard key={view.id} view={view} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {mine
                ? "No streaks going yet. Pick something to quit or build."
                : `${subject.user.name} doesn’t have a streak going right now.`}
            </p>
          )}
          {mine && (
            <Link
              href={newStreakHref}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Plus data-icon="inline-start" />
              New streak
            </Link>
          )}
          {streaks.retired.length > 0 && (
            <section className="flex flex-col gap-3" aria-labelledby="trophies">
              <h2
                id="trophies"
                className="flex items-center gap-2 text-sm font-semibold"
              >
                <Trophy className="size-4 text-primary" />
                Trophies
              </h2>
              <div className="grid items-start gap-4 sm:grid-cols-2">
                {streaks.retired.map((view) => (
                  <StreakCard key={view.id} view={view} />
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ProfileDayPicker
              base={base}
              circleId={circleId}
              day={day}
              today={today}
            />
            {mine && day === today && <AddTaskButton />}
          </div>
          {day === today && (
            <p className="text-xs text-muted-foreground">
              Submit proof within 24 hours of creating a task. Reviews have no
              deadline.
            </p>
          )}
          {day === today ? (
            <CurrentTaskList
              key={`${id}:${day}`}
              tasks={tasks.map(toSocialTask)}
              day={day}
              mine={mine}
              focusId={
                typeof params.focus === "string" ? params.focus : undefined
              }
            />
          ) : (
            <TaskList
              key={`${id}:${day}`}
              tasks={tasks.map(toSocialTask)}
              mine={mine}
              historical={day !== today}
              focusId={
                typeof params.focus === "string" ? params.focus : undefined
              }
            />
          )}
        </>
      )}
    </>
  );
}
