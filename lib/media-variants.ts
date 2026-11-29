// Shared by the worker, the media route and the player. No server imports.

export type MediaVariant = {
  key: string;
  width: number;
  height: number;
  sizeBytes: number;
};

// The full-size photo members open, and the smaller copies feeds load.
export const photoMasterEdge = 4096;
// Animated photos (GIFs) keep every frame, so their full size stays smaller.
export const animatedPhotoEdge = 1280;
export const photoWidths = [480, 1280];
// Smaller video copies by short side. The published file keeps source resolution.
export const videoRenditions = [{ short: 1080 }, { short: 720 }];
export const maxVariantAttempts = 3;

export function mediaVariants(value: unknown): MediaVariant[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is MediaVariant =>
      Boolean(item) &&
      typeof item.key === "string" &&
      item.width > 0 &&
      item.height > 0 &&
      item.sizeBytes > 0,
  );
}

export const shortSide = (size: { width: number; height: number }) =>
  Math.min(size.width, size.height);

// A copy must be meaningfully smaller than what it is made from.
export function photoWidthsFor(width: number) {
  return photoWidths.filter((target) => target < width);
}
export function videoRenditionsFor(size: { width: number; height: number }) {
  return videoRenditions.filter((item) => item.short * 1.2 <= shortSide(size));
}

// The smallest copy at least as wide as requested, otherwise the full photo.
export function photoVariantFor(variants: MediaVariant[], width: number) {
  return variants
    .filter((item) => item.width >= width)
    .sort((a, b) => a.width - b.width)[0];
}

export type VideoSource = { url: string; width: number; height: number };

// Pick the smallest file that still fills the player on this screen. `box` is
// the player's CSS size; videos are letterboxed inside it.
export function pickVideoSource<T extends { width: number; height: number }>(
  sources: T[],
  box: { width: number; height: number },
  pixelRatio: number,
  conserve = false,
) {
  const sorted = [...sources].sort((a, b) => shortSide(a) - shortSide(b));
  if (!sorted.length) return undefined;
  if (conserve || !(box.width > 0) || !(box.height > 0)) return sorted[0];
  const largest = sorted[sorted.length - 1];
  const scale = Math.min(
    box.width / largest.width,
    box.height / largest.height,
  );
  // Slight upscaling is invisible; a file twice the needed size is not free.
  const needed = largest.width * scale * pixelRatio * 0.9;
  return sorted.find((item) => item.width >= needed) ?? largest;
}
