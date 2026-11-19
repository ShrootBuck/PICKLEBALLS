import { z } from "zod";

// Shared by the server and the Expo app. No server imports.

/** Longest session a timelapse can claim. */
export const maxTimelapseSeconds = 48 * 3600;
/** How far a phone clock may run ahead of the server. */
const clockSkewMs = 5 * 60 * 1000;

/** The recording session the app reports with a timelapse upload. */
export const timelapseSchema = z
  .object({
    startedAt: z.number().int().positive(),
    endedAt: z.number().int().positive(),
    activeSeconds: z.number().positive().max(maxTimelapseSeconds),
  })
  .refine(
    (v) =>
      v.endedAt > v.startedAt &&
      v.endedAt - v.startedAt <= maxTimelapseSeconds * 1000 &&
      // Pauses only ever shorten the active time.
      v.activeSeconds <= (v.endedAt - v.startedAt) / 1000 + 5,
    "This timelapse session doesn't add up.",
  );
export type TimelapseSession = z.infer<typeof timelapseSchema>;

export function timelapseFromClient(value: unknown, now = Date.now()) {
  const parsed = timelapseSchema.safeParse(value);
  return parsed.success && parsed.data.endedAt <= now + clockSkewMs
    ? parsed.data
    : null;
}

/**
 * The "Recorded in app" badge for a stored upload. A timelapse is a speed-up,
 * so a processed video longer than its session loses the badge.
 */
export function timelapseBadge(media: {
  timelapse?: unknown;
  duration: number | null;
}): TimelapseSession | null {
  const parsed = timelapseSchema.safeParse(media.timelapse);
  if (!parsed.success) return null;
  if (media.duration != null && media.duration > parsed.data.activeSeconds + 1)
    return null;
  return parsed.data;
}

/** "22m 40s", "1h 05m" or "45s". */
export function formatTimelapseDuration(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}
