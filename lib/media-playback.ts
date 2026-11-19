import { createHash } from "node:crypto";
import {
  mediaVariants,
  shortSide,
  type VideoSource,
} from "@/lib/media-variants";
import { timelapseBadge } from "@/lib/timelapse-policy";

export function mediaVersion(key: string) {
  return createHash("sha256").update(key).digest("hex").slice(0, 24);
}

export async function playbackTicket(media: {
  id: string;
  objectKey: string;
  mimeType: string;
  duration: number | null;
  posterKey: string | null;
  width: number | null;
  height: number | null;
  variants: unknown;
  timelapse?: unknown;
}) {
  const url = `/api/media/${media.id}?v=${mediaVersion(media.objectKey)}`;
  // Every file this video can play from. The player picks the smallest one
  // that fills its box; `url` stays the full-quality file.
  const sources: VideoSource[] =
    media.width && media.height
      ? [
          { url, width: media.width, height: media.height },
          ...mediaVariants(media.variants).map((item) => ({
            url: `/api/media/${media.id}?r=${shortSide(item)}&v=${mediaVersion(item.key)}`,
            width: item.width,
            height: item.height,
          })),
        ]
      : [];
  return {
    url,
    sources,
    // Sessions opened before this release schedule a refresh from this time.
    expiresAt: Date.now() + 6 * 3600 * 1000,
    duration: media.duration,
    poster: media.posterKey ? `/api/media/${media.id}?poster=1` : null,
    // Set when the Expo app recorded this video as a timelapse.
    timelapse: timelapseBadge(media),
  };
}
