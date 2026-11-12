import "server-only";

import sharp from "sharp";
import { DomainError } from "@/lib/errors";
import { maxPhotoBytes } from "@/lib/media-policy";
import { photoMasterEdge, photoWidthsFor } from "@/lib/media-variants";

const allowedFormats = new Set(["jpeg", "png", "webp", "heif"]);
const allowedMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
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
      limitInputPixels: 100_000_000,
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
      limitInputPixels: 100_000_000,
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
  const variants: RenderedPhoto[] = [];
  for (const target of photoWidthsFor(width)) {
    const { data, info } = await sharp(photo, { limitInputPixels: 100_000_000 })
      .resize({ width: target, withoutEnlargement: true })
      .webp({ quality: 80, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    variants.push({
      data: new Uint8Array(data),
      width: info.width,
      height: info.height,
    });
  }
  return variants;
}

// One decode of the upload yields the full-size photo; copies derive from it.
export async function renderPhoto(input: Uint8Array, mimeType: string) {
  if (!allowedMimeTypes.has(mimeType.toLowerCase()))
    throw new DomainError("Use a PNG, JPEG, WebP, or HEIC image.");
  let metadata: { format?: string } | undefined;
  try {
    metadata = await sharp(input, {
      failOn: "error",
      limitInputPixels: 100_000_000,
    }).metadata();
  } catch {
    throw new DomainError("Could not read that image. Try another file.");
  }
  if (!metadata.format || !allowedFormats.has(metadata.format))
    throw new DomainError("Use a real PNG, JPEG, WebP, or HEIC image.");
  try {
    const { data, info } = await sharp(input, {
      failOn: "error",
      limitInputPixels: 100_000_000,
    })
      .rotate()
      .resize({
        width: photoMasterEdge,
        height: photoMasterEdge,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    if (!info.width || !info.height)
      throw new DomainError("Could not decode image.");
    const master: RenderedPhoto = {
      data: new Uint8Array(data),
      width: info.width,
      height: info.height,
    };
    return { master, variants: await photoVariants(master.data, info.width) };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("Could not process that image. Try another file.");
  }
}

export async function photoSize(photo: Uint8Array) {
  const { width, height } = await sharp(photo, {
    limitInputPixels: 100_000_000,
  }).metadata();
  if (!width || !height) throw new Error("Could not measure photo.");
  return { width, height };
}
