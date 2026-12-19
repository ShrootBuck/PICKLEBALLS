import { z } from "zod";
import { DomainError } from "@/lib/errors";

export const sleepExtractionSchema = z.object({
  source: z.enum(["apple_health", "garmin_connect", "unknown"]),
  metric: z.enum(["time_asleep", "sleep_duration", "other"]),
  period: z.enum(["one_night", "other"]),
  wakeDate: z
    .string()
    .nullable()
    .describe("YYYY-MM-DD if shown or relative, otherwise null"),
  hours: z.number().int().min(0).max(24).nullable(),
  minutes: z.number().int().min(0).max(59).nullable(),
});

export function validateSleepExtraction(
  raw: z.infer<typeof sleepExtractionSchema>,
  today: string,
) {
  if (
    raw.period !== "one_night" ||
    !(
      (raw.source === "apple_health" && raw.metric === "time_asleep") ||
      (raw.source === "garmin_connect" && raw.metric === "sleep_duration")
    )
  ) {
    throw new DomainError(
      "Show one night of sleep in Apple Health or Garmin Connect with the total time asleep visible.",
    );
  }
  if (raw.wakeDate !== null && raw.wakeDate !== today)
    throw new DomainError("Choose last night’s sleep report, ending today.");
  const total =
    raw.hours === null || raw.minutes === null
      ? 0
      : raw.hours * 60 + raw.minutes;
  if (total < 1 || total > 1440)
    throw new DomainError(
      "Couldn’t read the duration. Try a clearer screenshot with the hours and minutes visible.",
    );
  return total;
}
