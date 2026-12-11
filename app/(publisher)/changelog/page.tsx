import "katex/dist/katex.min.css";
import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { WebAd } from "@/components/ads/web-ad";
import { ChangelogMarkdown } from "@/components/changelog-markdown";
import { PageHeader } from "@/components/layout/page-header";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { type ChangelogEntry, changelogEntries } from "@/lib/changelog";
import { getRequestMembership } from "@/lib/request";
import { sourceRepositoryUrl } from "@/lib/source-code";
import { dateKey, formatHistoryTime, shiftDateKey } from "@/lib/time";

export const metadata: Metadata = { title: "Changelog" };

function dayKey(timestamp: number, timeZone: string) {
  return dateKey(timeZone, new Date(timestamp));
}

function dayLabel(firstTimestamp: number, now: number, timeZone: string) {
  const key = dayKey(firstTimestamp, timeZone);
  if (key === dayKey(now, timeZone)) return "Today";
  if (key === shiftDateKey(dayKey(now, timeZone), -1)) return "Yesterday";
  const sameYear =
    dayKey(firstTimestamp, timeZone).slice(0, 4) ===
    dayKey(now, timeZone).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" as const }),
  }).format(firstTimestamp);
}

type DayGroup = { key: string; label: string; entries: ChangelogEntry[] };

function groupByDay(
  entries: ChangelogEntry[],
  now: number,
  timeZone: string,
): DayGroup[] {
  const sorted = [...entries].sort((a, b) => b.timestamp - a.timestamp);
  const groups: DayGroup[] = [];
  for (const entry of sorted) {
    const key = dayKey(entry.timestamp, timeZone);
    const current = groups.at(-1);
    if (current && current.key === key) {
      current.entries.push(entry);
    } else {
      groups.push({
        key,
        label: dayLabel(entry.timestamp, now, timeZone),
        entries: [entry],
      });
    }
  }
  return groups;
}

export default async function ChangelogPage() {
  const requestHeaders = await headers();
  const showAds =
    requestHeaders.has("x-publisher-nonce") ||
    process.env.PB_TEST_DATABASE === "disposable-docker";
  const context = await getRequestMembership(requestHeaders);
  const timeZone = context?.membership.circle.timeZone ?? "America/Phoenix";
  const groups = groupByDay(changelogEntries, Date.now(), timeZone);

  return (
    <main className="public-brand mx-auto flex max-w-3xl flex-col gap-6 px-5 py-8 sm:py-12">
      <a href="/" className="social-wordmark w-fit">
        <span className="brand-symbol" aria-hidden="true">
          p.
        </span>{" "}
        Pickle Balls
      </a>
      <PageHeader title="Changelog" />
      {showAds && <WebAd placement="banner" />}
      {groups.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ScrollText />
            </EmptyMedia>
            <EmptyTitle>Nothing yet</EmptyTitle>
            <EmptyDescription>No updates yet.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-8">
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <div className="mb-3 flex items-center gap-3">
                <h2 className="shrink-0 text-xs font-medium text-muted-foreground">
                  {group.label}
                </h2>
                <div aria-hidden="true" className="h-px flex-1 bg-border" />
              </div>
              <div className="flex flex-col gap-4">
                {group.entries.map((entry) => (
                  <Card key={`${entry.timestamp}-${entry.title}`} size="sm">
                    <CardHeader>
                      <CardDescription>
                        <time
                          dateTime={new Date(entry.timestamp).toISOString()}
                        >
                          {formatHistoryTime(
                            new Date(entry.timestamp),
                            timeZone,
                          )}
                        </time>
                      </CardDescription>
                      <CardTitle className="break-words">
                        {entry.title}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ChangelogMarkdown value={entry.description} />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      <nav
        className="flex flex-wrap gap-5 text-sm underline underline-offset-4"
        aria-label="Footer navigation"
      >
        <a href="/">Back to home</a>
        <a href="/privacy">Privacy</a>
        <a href={sourceRepositoryUrl}>Source on GitHub</a>
      </nav>
    </main>
  );
}
