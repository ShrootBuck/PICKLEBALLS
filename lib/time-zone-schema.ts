import { z } from "zod";
import { normalizeTimeZone } from "@/lib/time";

export const timeZoneSchema = z
  .string()
  .max(100)
  .transform((value, context) => {
    const zone = normalizeTimeZone(value);
    if (zone) return zone;
    context.addIssue({ code: "custom", message: "Choose a valid time zone." });
    return z.NEVER;
  });
