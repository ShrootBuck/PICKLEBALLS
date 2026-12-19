import { ChevronLeft, ChevronRight, Moon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { LogSleep, RemoveSleep } from "@/components/sleep/controls";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { memberHref } from "@/lib/navigation";
import { requirePageMembership } from "@/lib/request";
import { formatScreenTime } from "@/lib/screen-time";
import { sleepBoard } from "@/lib/sleep-server";
import { formatDayShort, shiftDateKey } from "@/lib/time";

export const metadata: Metadata = { title: "Sleep" };

export default async function SleepPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string }>;
}) {
  const {
    membership: { userId, circleId, circle },
  } = await requirePageMembership();
  const requested = (await searchParams).day;
  const { day, today, history, average, members } = await sleepBoard(
    userId,
    circleId,
    circle.timeZone,
    typeof requested === "string" ? requested : undefined,
  );
  const href = (date: string) =>
    date === today ? "/sleep" : `/sleep?day=${date}`;
  const count = history.filter((night) => night.minutes !== null).length;
  const max = Math.max(600, ...history.map((night) => night.minutes ?? 0));
  const lastNight = history.at(-1)?.minutes;
  return (
    <>
      <PageHeader
        title="Sleep"
        actions={<LogSleep logged={lastNight != null} />}
      />
      <div className="screen-time-layout">
        <Card>
          <CardContent>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-medium">
                <Moon className="size-4 text-primary" />
                Your last 7 nights
              </h2>
              <span className="text-xs text-muted-foreground">
                {count} of 7 logged
              </span>
            </div>
            {average !== null ? (
              <>
                <p className="mt-4 flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tracking-tight tabular-nums">
                    {formatScreenTime(average)}
                  </span>
                  <span className="text-sm text-muted-foreground">average</span>
                </p>
                <nav
                  aria-label="Your sleep history"
                  className="mt-5 grid grid-cols-7 gap-0.5"
                >
                  {history.map((night) => {
                    const label = formatDayShort(night.day);
                    const duration =
                      night.minutes === null
                        ? "Not logged"
                        : formatScreenTime(night.minutes);
                    return (
                      <Link
                        key={night.day}
                        href={href(night.day)}
                        aria-label={`${label}, ${duration}`}
                        title={`${label} · ${duration}`}
                        aria-current={night.day === day ? "date" : undefined}
                        className={`flex min-w-0 flex-col items-center gap-2 rounded-md py-2 text-xs hover:bg-muted/60 ${night.day === day ? "bg-primary/5 text-primary" : "text-muted-foreground"}`}
                      >
                        <span className="text-[11px] tabular-nums sm:text-xs">
                          {night.minutes === null
                            ? "·"
                            : `${Math.floor(night.minutes / 60)}:${String(night.minutes % 60).padStart(2, "0")}`}
                        </span>
                        <span className="flex h-28 w-3/5 max-w-10 items-end rounded-md bg-muted sm:h-40">
                          {night.minutes !== null && (
                            <span
                              className={`w-full rounded-md ${night.day === day ? "bg-primary" : "bg-primary/45"}`}
                              style={{
                                height: `${(night.minutes / max) * 100}%`,
                              }}
                            />
                          )}
                        </span>
                        <span className="font-medium">{label.slice(0, 3)}</span>
                      </Link>
                    );
                  })}
                </nav>
              </>
            ) : (
              <div className="mt-6 flex flex-col gap-2">
                <h3 className="text-xl font-semibold tracking-tight">
                  How long did you sleep?
                </h3>
                <p className="max-w-sm text-sm text-muted-foreground">
                  Log last night with an Apple Health or Garmin Connect
                  screenshot to start your weekly chart. Only the duration is
                  shared.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
        <section aria-label="Circle sleep" className="min-w-0">
          <nav
            aria-label="Wake-up date"
            className="flex items-center justify-between gap-2 border-b pb-3"
          >
            <Link
              href={href(shiftDateKey(day, -1))}
              aria-label="Previous day"
              className={buttonVariants({
                variant: "outline",
                size: "icon-sm",
              })}
            >
              <ChevronLeft />
            </Link>
            <div className="text-center">
              <h2 className="font-semibold">
                {day === today ? "Last night" : formatDayShort(day)}
              </h2>
              {day === today ? (
                <p className="text-xs text-muted-foreground">
                  Woke up {formatDayShort(day)}
                </p>
              ) : (
                <Link
                  className="text-xs text-primary hover:underline"
                  href="/sleep"
                >
                  Back to last night
                </Link>
              )}
            </div>
            {day < today ? (
              <Link
                href={href(shiftDateKey(day, 1))}
                className={buttonVariants({
                  variant: "outline",
                  size: "icon-sm",
                })}
                aria-label="Next day"
              >
                <ChevronRight />
              </Link>
            ) : (
              <span className="size-8" />
            )}
          </nav>
          {members.map((person) => (
            <article
              key={person.userId}
              className="screen-time-row"
              data-mine={person.userId === userId || undefined}
            >
              <Link
                href={memberHref(circleId, person.userId)}
                className="flex min-w-0 flex-1 items-center gap-2.5"
              >
                <Avatar className="size-9">
                  <AvatarImage
                    src={person.image ?? undefined}
                    userId={person.userId}
                    alt=""
                  />
                  <AvatarFallback>{person.initials ?? "PB"}</AvatarFallback>
                </Avatar>
                <span className="truncate text-sm font-medium">
                  {person.name}
                  {person.userId === userId ? " (you)" : ""}
                </span>
              </Link>
              {person.minutes === null ? (
                <span className="text-sm text-muted-foreground">
                  Not logged
                </span>
              ) : (
                <div className="flex items-center gap-1 text-sm font-medium tabular-nums">
                  {formatScreenTime(person.minutes)}
                  {person.userId === userId && <RemoveSleep day={day} />}
                </div>
              )}
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
