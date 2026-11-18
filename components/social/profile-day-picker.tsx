"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { parseDateKey, shiftDateKey } from "@/lib/time";

export function ProfileDayPicker({
  base,
  circleId,
  day,
  today,
}: {
  base: string;
  circleId: string;
  day: string;
  today: string;
}) {
  const router = useRouter();
  const href = (date: string) =>
    `${base}?${new URLSearchParams({ circle: circleId, tab: "tasks", day: date })}`;
  return (
    <nav
      className="flex min-w-0 flex-wrap items-center gap-1"
      aria-label="Task date"
    >
      <Link
        href={href(shiftDateKey(day, -1))}
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        aria-label="Previous day"
      >
        <ChevronLeft />
      </Link>
      <DatePicker
        value={day}
        max={today}
        today={today}
        title="View tasks on a date"
        aria-label="View tasks on a date"
        size="sm"
        onChange={(value) => {
          if (parseDateKey(value) && value <= today && value !== day)
            router.push(href(value));
        }}
      />
      {day < today ? (
        <>
          <Link
            href={href(shiftDateKey(day, 1))}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            aria-label="Next day"
          >
            <ChevronRight />
          </Link>
          <Link
            href={href(today)}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Today
          </Link>
        </>
      ) : (
        <Button variant="ghost" size="icon-sm" aria-label="Next day" disabled>
          <ChevronRight />
        </Button>
      )}
    </nav>
  );
}
