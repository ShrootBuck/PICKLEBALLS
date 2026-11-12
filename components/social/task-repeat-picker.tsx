"use client";

import { useId } from "react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { repeatLabel } from "@/lib/recurring-task-policy";
import { WEEKDAY_NAMES } from "@/lib/streak-policy";

// Monday first, matching the streak schedule picker.
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function TaskRepeatPicker({
  value,
  onChange,
  disabled,
  required = false,
}: {
  value: number[];
  onChange: (days: number[]) => void;
  disabled: boolean;
  // An existing repeat always keeps at least one day.
  required?: boolean;
}) {
  const id = useId();
  return (
    <Field data-disabled={disabled}>
      <FieldLabel id={`${id}-label`}>
        Repeat{" "}
        {!required && (
          <span className="font-normal text-muted-foreground">(optional)</span>
        )}
      </FieldLabel>
      <ToggleGroup
        multiple
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        value={value.map(String)}
        variant="outline"
        spacing={1}
        className="w-full"
        disabled={disabled}
        onValueChange={(values) => {
          if (values.length || !required)
            onChange(values.map(Number).sort((a, b) => a - b));
        }}
      >
        {ORDER.map((day) => (
          <ToggleGroupItem
            key={day}
            value={String(day)}
            aria-label={WEEKDAY_NAMES[day]}
            className="min-w-0 flex-1 px-0"
          >
            {WEEKDAY_NAMES[day].slice(0, 2)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldDescription id={`${id}-hint`}>
        {value.length
          ? `${repeatLabel(value)}. A new task appears on each of those days, with proof due by the end of the day.`
          : "Pick days to bring this task back every week."}
      </FieldDescription>
    </Field>
  );
}
