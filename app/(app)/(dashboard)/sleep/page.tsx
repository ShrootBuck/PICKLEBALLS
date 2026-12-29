import type { Metadata } from "next";
import { SleepView } from "@/components/sleep/sleep-view";
import { requirePageMembership } from "@/lib/request";
import { sleepBoard } from "@/lib/sleep-server";
import { dateKey, parseDateKey } from "@/lib/time";

export const metadata: Metadata = { title: "Sleep" };
export default async function SleepPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string; member?: string }>;
}) {
  const { membership } = await requirePageMembership();
  const { day, member } = await searchParams;
  const today = dateKey(membership.circle.timeZone);
  const valid =
    typeof day === "string" &&
    parseDateKey(day) &&
    day >= "1970-01-01" &&
    day <= today;
  const data = await sleepBoard(
    membership.userId,
    membership.circleId,
    valid ? day : null,
    typeof member === "string" ? member : null,
  );
  return (
    <SleepView
      key={membership.circleId}
      data={data}
      selected={typeof member === "string" ? member : ""}
    />
  );
}
