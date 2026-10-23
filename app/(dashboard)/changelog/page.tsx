import "katex/dist/katex.min.css";
import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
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
import { requirePageMembership } from "@/lib/request";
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
  const { membership } = await requirePageMembership();
  const timeZone = membership.circle.timeZone;
  const groups = groupByDay(changelogEntries, Date.now(), timeZone);

  return (
    <>
      <PageHeader title="Changelog" />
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
                <h2 className="shrink-0 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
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
    </>
  );
}
