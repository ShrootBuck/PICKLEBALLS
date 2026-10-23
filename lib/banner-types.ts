import { z } from "zod";
import { parseLocalDateTime } from "@/lib/time";
import { legacyTimeZone, timeZoneSchema } from "@/lib/time-zone-schema";

export const bannerChangedEvent = "pb:banners-changed";
export const bannerMessageLimit = 500;
export const bannerColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
export const bannerInputSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, "Enter a message.")
      .max(bannerMessageLimit),
    color: bannerColorSchema,
    dismissible: z.boolean(),
    timeZone: timeZoneSchema.default(legacyTimeZone),
    startsAt: z.string().max(30),
    endsAt: z.string().max(30),
  })
  .transform(({ timeZone, startsAt, endsAt, ...data }, context) => {
    const start = parseLocalDateTime(startsAt, timeZone);
    const end = parseLocalDateTime(endsAt, timeZone);
    if (!start)
      context.addIssue({
        code: "custom",
        path: ["startsAt"],
        message:
          "Choose a valid start time. This time may be skipped by a clock change.",
      });
    if (!end)
      context.addIssue({
        code: "custom",
        path: ["endsAt"],
        message:
          "Choose a valid end time. This time may be skipped by a clock change.",
      });
    if (!start || !end) return z.NEVER;
    return { ...data, startsAt: start, endsAt: end };
  })
  .refine((value) => value.endsAt > value.startsAt, {
    path: ["endsAt"],
    message: "End banner must be after Start banner.",
  });

export type Banner = {
  id: string;
  message: string;
  color: string;
  dismissible: boolean;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
};
export type BannerSnapshot = { banners: Banner[]; serverTime: number };

export function bannerStatus(banner: Banner, now: number) {
  if (now >= Date.parse(banner.endsAt)) return "Ended";
  return now < Date.parse(banner.startsAt) ? "Scheduled" : "Active";
}

// Always choose a foreground with at least 4.5:1 contrast for an opaque color.
export function bannerTextColor(color: string) {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance =
    channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05)
    ? "#000000"
    : "#ffffff";
}

export function bannerDismissalKey(banner: Banner) {
  return `pb:banner:${banner.id}:${banner.updatedAt}`;
}
