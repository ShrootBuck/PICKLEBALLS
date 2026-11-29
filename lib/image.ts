import "server-only";

import sharp from "sharp";
import { DomainError } from "@/lib/errors";
import { maxPhotoBytes } from "@/lib/media-policy";
import {
  animatedPhotoEdge,
  photoMasterEdge,
  photoWidthsFor,
} from "@/lib/media-variants";

const allowedFormats = new Set(["jpeg", "png", "webp", "heif"]);
const allowedMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
// Attachments also accept GIFs, which stay animated as animated WebP.
const attachmentFormats = new Set([...allowedFormats, "gif"]);
const attachmentMimeTypes = new Set([...allowedMimeTypes, "image/gif"]);
const pixelLimit = 100_000_000;
export const maxUploadBytes = maxPhotoBytes;

export async function sanitizeImage(file: File) {
  if (file.size <= 0 || file.size > maxUploadBytes) {
    throw new DomainError("Image must be between 1 byte and 100 MB.");
  }
  if (!allowedMimeTypes.has(file.type.toLowerCase())) {
    throw new DomainError("Use a PNG, JPEG, WebP, or HEIC image.");
  }

  const input = Buffer.from(await file.arrayBuffer());
  let metadata: { format?: string } | undefined;
  try {
    metadata = await sharp(input, {
      failOn: "error",
      limitInputPixels: pixelLimit,
    }).metadata();
  } catch {
    throw new DomainError("Could not read that image. Try another file.");
  }
  if (!metadata.format || !allowedFormats.has(metadata.format)) {
    throw new DomainError("Use a real PNG, JPEG, WebP, or HEIC image.");
  }

  try {
    const { data, info } = await sharp(input, {
      failOn: "error",
      limitInputPixels: pixelLimit,
    })
      .rotate()
      .resize({
        width: 2048,
        height: 2048,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 86, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    if (!info.width || !info.height)
      throw new DomainError("Could not decode image.");

    return {
      data: new Uint8Array(data),
      mimeType: "image/webp",
      sizeBytes: data.byteLength,
      width: info.width,
      height: info.height,
    };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("Could not process that image. Try another file.");
  }
}

export type RenderedPhoto = {
  data: Uint8Array;
  width: number;
  height: number;
};

// The smaller copies feeds load, made from an already sanitized photo.
export async function photoVariants(photo: Uint8Array, width: number) {
  const animated = await isAnimated(photo);
  const variants: RenderedPhoto[] = [];
  for (const target of photoWidthsFor(width)) {
    const { data, info } = await sharp(photo, {
      animated,
      limitInputPixels: pixelLimit,
    })
      .resize({ width: target, withoutEnlargement: true })
      .webp({ quality: 80, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    variants.push({
      data: new Uint8Array(data),
      width: info.width,
      // Animated output stacks every frame; keep one frame's height.
      height: info.pageHeight ?? info.height,
    });
  }
  return variants;
}

async function isAnimated(photo: Uint8Array) {
  const { pages } = await sharp(photo, {
    limitInputPixels: pixelLimit,
  }).metadata();
  return (pages ?? 1) > 1;
}

// One decode of the upload yields the full-size photo; copies derive from it.
export async function renderPhoto(input: Uint8Array, mimeType: string) {
  if (!attachmentMimeTypes.has(mimeType.toLowerCase()))
    throw new DomainError("Use a PNG, JPEG, WebP, HEIC, or GIF image.");
  let metadata:
    | { format?: string; width?: number; height?: number; pages?: number }
    | undefined;
  try {
    metadata = await sharp(input, {
      failOn: "error",
      limitInputPixels: pixelLimit,
    }).metadata();
  } catch {
    throw new DomainError("Could not read that image. Try another file.");
  }
  if (!metadata.format || !attachmentFormats.has(metadata.format))
    throw new DomainError("Use a real PNG, JPEG, WebP, HEIC, or GIF image.");
  const pages = metadata.pages ?? 1;
  const animated = pages > 1;
  // Every frame is decoded, so the pixel budget covers the whole animation.
  if (
    animated &&
    (metadata.width ?? 0) * (metadata.height ?? 0) * pages > pixelLimit
  )
    throw new DomainError(
      "That GIF is too long or too large. Try a shorter one.",
    );
  const edge = animated ? animatedPhotoEdge : photoMasterEdge;
  try {
    const { data, info } = await sharp(input, {
      animated,
      failOn: "error",
      limitInputPixels: animated ? false : pixelLimit,
    })
      .rotate()
      .resize({
        width: edge,
        height: edge,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: animated ? 82 : 90, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    const height = info.pageHeight ?? info.height;
    if (!info.width || !height)
      throw new DomainError("Could not decode image.");
    const master: RenderedPhoto = {
      data: new Uint8Array(data),
      width: info.width,
      height,
    };
    return { master, variants: await photoVariants(master.data, info.width) };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("Could not process that image. Try another file.");
  }
}

export async function photoSize(photo: Uint8Array) {
  const { width, height } = await sharp(photo, {
    limitInputPixels: pixelLimit,
  }).metadata();
  if (!width || !height) throw new Error("Could not measure photo.");
  return { width, height };
}
