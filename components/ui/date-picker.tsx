"use client";

import { CalendarIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { parseDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";

// Date keys (YYYY-MM-DD) are calendar days, not instants. The calendar works
// in local midnight dates, so convert by parts and never through a timezone.
function keyToDate(key: string | undefined) {
  if (!key || !parseDateKey(key)) return undefined;
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function dateToKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

const label = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

function shiftYears(date: Date, years: number) {
  return new Date(date.getFullYear() + years, date.getMonth(), 1);
}

export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  today,
  title = "Pick a date",
  placeholder = "Pick a date",
  clearable = false,
  disabled,
  size,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string;
  /** Selected day as YYYY-MM-DD, or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Earliest selectable day (YYYY-MM-DD). */
  min?: string;
  /** Latest selectable day (YYYY-MM-DD). */
  max?: string;
  /** The user's current day (YYYY-MM-DD), so "today" follows their zone. */
  today?: string;
  title?: string;
  placeholder?: string;
  clearable?: boolean;
  disabled?: boolean;
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = keyToDate(value);
  const minDate = keyToDate(min);
  const maxDate = keyToDate(max);
  const todayDate = keyToDate(today) ?? new Date();
  const parsed = parseDateKey(value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-label={ariaLabel}
        render={
          <Button
            type="button"
            variant="outline"
            size={size}
            className={cn(
              "justify-start font-normal",
              !parsed && "text-muted-foreground",
              className,
            )}
          />
        }
      >
        <CalendarIcon data-icon="inline-start" />
        {parsed ? label.format(parsed) : placeholder}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <PopoverTitle className="sr-only">{title}</PopoverTitle>
        <Calendar
          mode="single"
          captionLayout="dropdown"
          selected={selected}
          defaultMonth={selected ?? minDate ?? todayDate}
          today={todayDate}
          startMonth={minDate ?? shiftYears(todayDate, -5)}
          endMonth={maxDate ?? shiftYears(todayDate, 5)}
          disabled={[
            ...(minDate ? [{ before: minDate }] : []),
            ...(maxDate ? [{ after: maxDate }] : []),
          ]}
          autoFocus
          onSelect={(date) => {
            if (date) onChange(dateToKey(date));
            else if (clearable) onChange("");
            setOpen(false);
          }}
        />
        {clearable && value ? (
          <div className="border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              Clear date
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
