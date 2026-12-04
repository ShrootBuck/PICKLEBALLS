"use client";

import { useMemo } from "react";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { timeZoneLabel } from "@/lib/time";

export function TimeZoneField({
  id,
  value,
  onChange,
  disabled = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const zones = useMemo(
    () =>
      [
        ...new Set(["UTC", value, ...Intl.supportedValuesOf("timeZone")]),
      ].sort(),
    [value],
  );
  return (
    <Field data-disabled={disabled}>
      <FieldLabel htmlFor={id}>Time zone</FieldLabel>
      <Combobox
        items={zones}
        value={value}
        onValueChange={(zone) => {
          if (zone) onChange(zone);
        }}
        itemToStringLabel={timeZoneLabel}
        disabled={disabled}
      >
        <ComboboxInput
          id={id}
          type="search"
          placeholder="Search a city or region"
          aria-describedby={`${id}-hint`}
          className="w-full"
        />
        <ComboboxContent>
          <ComboboxEmpty>No matching time zones.</ComboboxEmpty>
          <ComboboxList>
            {(zone: string) => (
              <ComboboxItem key={zone} value={zone}>
                {timeZoneLabel(zone)}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FieldDescription id={`${id}-hint`}>
        Shared days, streaks, and reminders follow this time zone, including
        daylight saving changes.
      </FieldDescription>
    </Field>
  );
}
