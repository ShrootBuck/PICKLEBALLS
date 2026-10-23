import { z } from "zod";
import { normalizeTimeZone } from "@/lib/time";

// Only for existing data and requests from tabs opened before timezone support.
// New UI always supplies a zone; never use this for general date calculations.
export const legacyTimeZone = "America/Phoenix";
export const timeZoneSchema = z
  .string()
  .max(100)
  .transform((value, context) => {
    const zone = normalizeTimeZone(value);
    if (zone) return zone;
    context.addIssue({ code: "custom", message: "Choose a valid time zone." });
    return z.NEVER;
  });
