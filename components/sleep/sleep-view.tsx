"use client";
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Moon,
  Smartphone,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  duration,
  mainSleep,
  type SleepAudience,
  type SleepBoard,
  type SleepSession,
  sleepDay,
  sleepTime,
  stageColor,
  stageLabel,
  stageTotals,
} from "@/lib/sleep";
import { shiftDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";

function StageChart({ session }: { session: SleepSession }) {
  const { start, end, segments, timeZone } = session;
  const [cursor, seek] = useState<number>();
  const selected =
    cursor !== undefined
      ? segments.find((s) => s.start <= cursor && s.end > cursor)
      : null;
  const totals = stageTotals(session);
  const left = (at: number) => `${(100 * (at - start)) / (end - start)}%`;
  const row = (stage: SleepSession["segments"][number]["stage"]) =>
    totals.findIndex((v) => v.stage === stage);
  const detail = selected
    ? stageLabel[selected.stage] +
      " · " +
      sleepTime(selected.start, timeZone) +
      " – " +
      sleepTime(selected.end, timeZone) +
      " · " +
      duration(selected.end - selected.start)
    : null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <span className="font-medium tabular-nums">
          {sleepTime(start, timeZone)} – {sleepTime(end, timeZone)}
        </span>
        <span className="text-xs text-muted-foreground">
          {timeZone.replaceAll("_", " ")}
        </span>
      </div>
      <div className="flex gap-3 text-xs text-muted-foreground">
        <div>
          {totals.map(({ stage }) => (
            <div key={stage} className="flex h-10 items-center">
              {stageLabel[stage]}
            </div>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 rounded-sm ring-ring has-focus-visible:ring-2">
          {totals.map(({ stage }) => (
            <div key={stage} className="h-10 border-b border-dashed" />
          ))}
          {segments.map((s, i) => {
            const last = segments[i - 1];
            const y = row(s.stage);
            const old = last ? row(last.stage) : y;
            return (
              <div key={s.start}>
                {last?.end === s.start && old !== y && (
                  <span
                    className="absolute w-0.5 opacity-40"
                    style={{
                      left: left(s.start),
                      top: 20 + 40 * Math.min(y, old),
                      height: 40 * Math.abs(y - old),
                      background: stageColor[s.stage],
                    }}
                  />
                )}
                <span
                  className="absolute h-6 rounded-[4px]"
                  style={{
                    top: 8 + y * 40,
                    left: left(s.start),
                    width: `${(100 * (s.end - s.start)) / (end - start)}%`,
                    background: stageColor[s.stage],
                    opacity: selected && selected !== s ? 0.48 : 1,
                  }}
                />
              </div>
            );
          })}
          {cursor !== undefined && (
            <span
              className="absolute inset-y-0 w-px bg-foreground"
              style={{ left: left(cursor) }}
            />
          )}
          <input
            type="range"
            aria-label="Explore sleep stages"
            min={start}
            max={end - 1}
            step={1000}
            value={cursor ?? start}
            aria-valuetext={detail ?? "Select a time"}
            className="absolute inset-0 size-full cursor-crosshair opacity-0"
            onChange={(e) => seek(e.currentTarget.valueAsNumber)}
            onBlur={() => seek(undefined)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                const i = selected ? segments.indexOf(selected) : -1;
                seek(
                  segments[
                    Math.max(
                      0,
                      Math.min(
                        segments.length - 1,
                        i + (e.key === "ArrowRight" ? 1 : -1),
                      ),
                    )
                  ].start,
                );
              }
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
        {detail ? (
          <span className="text-foreground">{detail}</span>
        ) : (
          totals.map(({ stage, ms }) => (
            <span key={stage} className="flex items-center gap-1.5">
              <span
                className="size-2 rounded-full"
                style={{ background: stageColor[stage] }}
              />
              {stageLabel[stage]}{" "}
              <strong className="font-medium text-foreground">
                {duration(ms)}
              </strong>
            </span>
          ))
        )}
      </div>
    </div>
  );
}

function Sharing({ data }: { data: SleepBoard }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function stop(audience: SleepAudience) {
    setBusy(true);
    setError("");
    try {
      const resp = await fetch("/api/sleep/board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          viewerId: data.viewerId,
          action: "disable",
          audience,
          circleId: audience === "circle" ? data.circleId : undefined,
        }),
      });
      if (!resp.ok) throw new Error();
      router.refresh();
    } catch {
      setError("Couldn’t stop sharing. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Smartphone className="size-4 text-primary" />
          Apple Health
        </CardTitle>
        <CardDescription>
          {data.sharing
            ? "Your full sleep history and new nights are shared with " +
              data.circleName +
              "."
            : "Open Sleep in the iPhone app to share your full history with this circle."}
        </CardDescription>
      </CardHeader>
      {(data.sharing || data.publishing) && (
        <CardContent className="flex flex-col gap-3">
          {!data.connected ? (
            <p>Reconnect on your iPhone to resume syncing.</p>
          ) : data.importing ? (
            <p>Importing your sleep history…</p>
          ) : null}
          {data.sharing && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => stop("circle")}
            >
              Stop sharing with circle
            </Button>
          )}
          {data.publishing && (
            <>
              <span className="flex flex-wrap items-center gap-2 text-xs">
                <Globe className="size-4" />
                Also public on zaydkrunz.com/sleep
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => stop("website")}
              >
                Stop publishing
              </Button>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            Stopping the last destination deletes your synced copy. Apple Health
            keeps the original.
          </p>
          {error && <p role="alert">{error}</p>}
        </CardContent>
      )}
    </Card>
  );
}

export function SleepView({
  data,
  selected,
}: {
  data: SleepBoard;
  selected: string;
}) {
  const router = useRouter();
  const { day, today, members } = data;
  const person =
    members.find((p) => p.id === selected) ??
    members.find((p) => p.id === data.viewerId) ??
    members[0];
  const name = person?.id === data.viewerId ? "You" : person?.name;
  const night = person?.nights.find((n) => n.day === day);
  const href = (date: string, id = person?.id) =>
    "/sleep?" +
    new URLSearchParams({ day: date, ...(id ? { member: id } : {}) });
  const history = person?.nights ?? [];
  const max = Math.max(8 * 3600000, ...history.map((n) => n.asleep));
  const avg = history.length
    ? duration(
        history.reduce((total, n) => total + n.asleep, 0) / history.length,
      )
    : null;
  return (
    <>
      <PageHeader
        title="Sleep"
        description="Shared nights and naps by local wake date."
        actions={
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous day"
              disabled={day <= "1970-01-01"}
              onClick={() => router.push(href(shiftDateKey(day, -1)))}
            >
              <ChevronLeft />
            </Button>
            <DatePicker
              title="Wake date"
              value={day}
              min="1970-01-01"
              max={today}
              today={today}
              onChange={(date) => router.push(href(date))}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next day"
              disabled={day >= today}
              onClick={() => router.push(href(shiftDateKey(day, 1)))}
            >
              <ChevronRight />
            </Button>
          </div>
        }
      />
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(16rem,0.8fr)_minmax(0,1.55fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {person && (
            <Card>
              <CardHeader>
                <CardTitle>{data.circleName}</CardTitle>
                <CardDescription>
                  Pick someone to explore their night.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                {members.map((m) => {
                  const log = m.nights.find((n) => n.day === day);
                  const s = log ? mainSleep(log) : null;
                  return (
                    <Link
                      key={m.id}
                      scroll={false}
                      href={href(day, m.id)}
                      aria-current={m.id === person.id ? "true" : undefined}
                      className={cn(
                        "flex min-w-0 items-center gap-3 rounded-lg p-2 hover:bg-muted",
                        m.id === person.id &&
                          "bg-primary/10 ring-1 ring-primary/30",
                      )}
                    >
                      <Avatar>
                        {m.image && <AvatarImage src={m.image} alt="" />}
                        <AvatarFallback>{m.initials}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">
                          {m.id === data.viewerId ? "You" : m.name}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {s
                            ? sleepTime(s.start, s.timeZone) +
                              " – " +
                              sleepTime(s.end, s.timeZone)
                            : "No sleep recorded"}
                        </div>
                      </div>
                      {log && (
                        <span className="text-sm font-semibold tabular-nums">
                          {duration(log.asleep)}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          )}
          <div className="hidden lg:block">
            <Sharing data={data} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {night ? (
            <Card>
              <CardHeader>
                <CardDescription>
                  {name} · {sleepDay(day)}
                </CardDescription>
                <CardTitle>
                  <span className="text-3xl font-semibold tracking-tight tabular-nums">
                    {duration(night.asleep)}
                  </span>{" "}
                  asleep
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                {night.sessions.map((s) => (
                  <StageChart key={s.start} session={s} />
                ))}
              </CardContent>
            </Card>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Moon />
                </EmptyMedia>
                <EmptyTitle>
                  {person ? "No sleep recorded" : "No shared nights yet"}
                </EmptyTitle>
                <EmptyDescription>
                  {person
                    ? "Try another wake date or choose a night from the history below."
                    : "When someone shares sleep with this circle, their nights and stages will appear here."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {person && (
            <Card>
              <CardHeader>
                <CardTitle>30-day history</CardTitle>
                <CardDescription>
                  {avg
                    ? `${avg} average over ${history.length} recorded days`
                    : "No sleep in this window."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex h-28 items-end gap-0.5 sm:gap-1.5">
                  {Array.from({ length: 30 }, (_, i) => {
                    const date = shiftDateKey(day, i - 29);
                    const n = history.find((row) => row.day === date);
                    const label =
                      sleepDay(date) +
                      (n ? ` · ${duration(n.asleep)}` : " · no data");
                    return (
                      <Link
                        key={date}
                        scroll={false}
                        href={href(date)}
                        aria-label={label}
                        title={label}
                        className="flex h-full min-w-0 flex-1 items-end rounded-md hover:bg-muted"
                      >
                        <span
                          className={cn(
                            "w-full rounded-sm",
                            !n
                              ? "bg-border"
                              : date === day
                                ? "bg-primary"
                                : "bg-primary/55 hover:bg-primary",
                          )}
                          style={{
                            height: n ? `${(100 * n.asleep) / max}%` : 3,
                          }}
                        />
                      </Link>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                  <span>{sleepDay(shiftDateKey(day, -29)).split(",")[1]}</span>
                  <span>{sleepDay(day).split(",")[1]}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {day > "1970-01-30" && (
                    <Link
                      href={href(shiftDateKey(day, -30))}
                      className={buttonVariants({
                        variant: "ghost",
                        size: "sm",
                      })}
                    >
                      <ChevronLeft data-icon="inline-start" />
                      Earlier
                    </Link>
                  )}
                  {day < today && (
                    <Link
                      href={href(today)}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      Today
                    </Link>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
          <div className="lg:hidden">
            <Sharing data={data} />
          </div>
        </div>
      </div>
    </>
  );
}
