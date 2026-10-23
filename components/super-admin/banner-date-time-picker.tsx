"use client";

import { CalendarIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { dateKey, parseLocalDateTime } from "@/lib/time";

const hours = Array.from({ length: 12 }, (_, index) => String(index + 1));
const minutes = Array.from({ length: 60 }, (_, index) =>
  String(index).padStart(2, "0"),
);
const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function BannerDateTimePicker({
  id,
  timeZone,
  label,
  value,
  onChange,
  disabled,
  invalid,
}: {
  id: string;
  timeZone: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  invalid: boolean;
}) {
  const [open, setOpen] = useState(false);
  const date = parseLocalDateTime(value, timeZone) ?? undefined;
  const [day, time = "00:00"] = value.split("T");
  const [year, month, dayOfMonth] = day.split("-").map(Number);
  const [hour, minute] = time.split(":");
  const hour24 = Number(hour);
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = String(hour24 % 12 || 12);

  function changeTime(
    nextHour: string,
    nextMinute: string,
    nextPeriod: string,
  ) {
    const nextHour24 = (Number(nextHour) % 12) + (nextPeriod === "PM" ? 12 : 0);
    onChange(`${day}T${String(nextHour24).padStart(2, "0")}:${nextMinute}`);
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          id={id}
          disabled={disabled}
          aria-invalid={invalid}
          render={
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start"
            />
          }
        >
          <CalendarIcon data-icon="inline-start" />
          {date ? `${months[month - 1]} ${dayOfMonth}, ${year}` : "Pick a date"}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <PopoverTitle className="sr-only">{label} date</PopoverTitle>
          <Calendar
            mode="single"
            required
            selected={date}
            defaultMonth={date}
            timeZone={timeZone}
            disabled={disabled}
            autoFocus
            onSelect={(selected) => {
              onChange(`${dateKey(timeZone, selected)}T${time}`);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <div className="grid grid-cols-3 gap-2">
        {[
          {
            name: "hour",
            value: hour12,
            options: hours,
            change: (next: string) => changeTime(next, minute, period),
          },
          {
            name: "minute",
            value: minute,
            options: minutes,
            change: (next: string) => changeTime(hour12, next, period),
          },
          {
            name: "AM/PM",
            value: period,
            options: ["AM", "PM"],
            change: (next: string) => changeTime(hour12, minute, next),
          },
        ].map((part) => (
          <Select
            key={part.name}
            value={part.value}
            disabled={disabled}
            onValueChange={(next) => {
              if (next) part.change(next);
            }}
          >
            <SelectTrigger
              className="w-full"
              aria-label={`${label} ${part.name}`}
              aria-invalid={invalid}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {part.options.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        ))}
      </div>
    </div>
  );
}
