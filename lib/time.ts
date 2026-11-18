import { Temporal } from "@js-temporal/polyfill";

// Calendar calculations always require an explicit zone. UTC is only a stable
// server-rendered placeholder for personal timestamps before browser hydration.
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string, options: Intl.DateTimeFormatOptions) {
  const key = JSON.stringify([timeZone, options]);
  let value = formatters.get(key);
  if (!value) {
    value = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
    if (formatters.size >= 256) formatters.clear();
    formatters.set(key, value);
  }
  return value;
}

export function normalizeTimeZone(value: string): string | null {
  // Accept named IANA zones, including aliases and UTC, never bare offsets.
  if (!value || value.length > 100 || /^[+-]/.test(value)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: value,
    }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function browserTimeZone() {
  return (
    normalizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC"
  );
}

// Some browser ICU releases still return these older IANA names. Display the
// current city spelling while preserving the valid identifier sent to the API.
const zoneDisplayNames: Record<string, string> = {
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Calcutta": "Asia/Kolkata",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Godthab": "America/Nuuk",
  "Asia/Rangoon": "Asia/Yangon",
};
export function timeZoneLabel(timeZone: string) {
  return (zoneDisplayNames[timeZone] ?? timeZone)
    .replaceAll("_", " ")
    .replaceAll("/", " / ");
}

export function dateKey(timeZone: string, now = new Date()) {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

export function zonedHour(timeZone: string, now = new Date()) {
  return Temporal.Instant.fromEpochMilliseconds(
    now.getTime(),
  ).toZonedDateTimeISO(timeZone).hour;
}

export function parseDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? date
    : null;
}

export function requireDateKey(value: string) {
  const date = parseDateKey(value);
  if (!date) throw new Error("Invalid calendar date.");
  return date;
}

// Reject nonexistent wall times during a forward clock change. A repeated
// wall time selects its first occurrence, consistently on server and browser.
export function wallTimeToDate(
  dayKey: string,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string,
) {
  if (!parseDateKey(dayKey)) return null;
  try {
    const [year, month, day] = dayKey.split("-").map(Number);
    const local = Temporal.PlainDateTime.from(
      { year, month, day, hour, minute, second, millisecond: ms },
      { overflow: "reject" },
    );
    const zoned = local.toZonedDateTime(timeZone, {
      disambiguation: "earlier",
    });
    if (!zoned.toPlainDateTime().equals(local)) return null;
    return new Date(zoned.epochMilliseconds);
  } catch {
    return null;
  }
}

export function localDateTimeValue(
  date: Date,
  timeZone: string,
  seconds = false,
) {
  const local = Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime();
  return local.toString({ smallestUnit: seconds ? "millisecond" : "minute" });
}

export function parseLocalDateTime(value: string, timeZone: string) {
  const match =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
      value.trim(),
    );
  if (!match) return null;
  return wallTimeToDate(
    match[1],
    Number(match[2]),
    Number(match[3]),
    Number(match[4] ?? 0),
    Number((match[5] ?? "0").padEnd(3, "0")),
    timeZone,
  );
}

export function dayStart(day: string, timeZone: string) {
  // PlainDate -> ZonedDateTime handles even zones whose midnight is skipped.
  return new Date(
    Temporal.PlainDate.from(day).toZonedDateTime(timeZone).epochMilliseconds,
  );
}

export function dayDueAt(day: string, timeZone: string) {
  if (!parseDateKey(day)) return null;
  return new Date(
    Temporal.PlainDate.from(day).add({ days: 1 }).toZonedDateTime(timeZone)
      .epochMilliseconds - 1,
  );
}

// A date-only key already identifies its calendar day. Never shift it through
// a timezone: UTC+14 can turn a synthetic noon into the following day.
export function formatDayLong(dayKey: string) {
  const date = parseDateKey(dayKey);
  return date
    ? formatter("UTC", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }).format(date)
    : dayKey;
}
export function formatDayShort(dayKey: string) {
  const date = parseDateKey(dayKey);
  return date
    ? formatter("UTC", {
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(date)
    : dayKey;
}

export function formatReplyTime(date: Date | string, timeZone: string) {
  const parts = formatter(timeZone, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
  }).formatToParts(new Date(date));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value ?? "";
  return `${part("month")} ${part("day")}, ${part("hour")}:${part("minute")} ${part("dayPeriod")}`;
}
export function formatHistoryTime(date: Date | string, timeZone: string) {
  return formatter(timeZone, { hour: "numeric", minute: "2-digit" }).format(
    new Date(date),
  );
}
export function formatProofTime(date: Date | string, timeZone: string) {
  return formatter(timeZone, { dateStyle: "short", timeStyle: "short" }).format(
    new Date(date),
  );
}
export function formatCalendarDate(date: Date | string, timeZone: string) {
  return formatter(timeZone, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(date));
}
export function formatMemberJoined(date: Date | string, timeZone: string) {
  return formatter(timeZone, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(new Date(date));
}
export function shiftDateKey(dayKey: string, days: number) {
  const date = requireDateKey(dayKey);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
