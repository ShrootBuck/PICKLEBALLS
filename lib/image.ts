import "server-only";

import { join } from "node:path";
import { Worker } from "node:worker_threads";
import sharp, { type Metadata } from "sharp";
import { DomainError } from "@/lib/errors";
import {
  type KeepableFormat,
  keepableMimeTypes,
  stripImageMetadata,
} from "@/lib/image-metadata";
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

function needsHevcDecoder(metadata: Metadata) {
  return metadata.format === "heif" && metadata.compression === "hevc";
}

async function photoInput(
  input: Uint8Array,
  metadata: Metadata,
  animated = false,
) {
  if (!needsHevcDecoder(metadata))
    return sharp(input, {
      animated,
      failOn: "error",
      limitInputPixels: animated ? false : pixelLimit,
    });

  // Sharp's prebuilt HEIF loader reads the header but lacks an HEVC codec.
  // Bound each decode and release the WASM heap when the worker exits.
  const worker = new Worker(
    /* turbopackIgnore: true */ join(process.cwd(), "lib/heic-decoder.mjs"),
    {
      workerData: { input, pixelLimit },
      execArgv: [],
      env: {},
      stdout: true,
      stderr: true,
    },
  );
  worker.stdout.resume();
  worker.stderr.resume();
  const timeout = setTimeout(() => void worker.terminate(), 30_000);
  try {
    const { pixels, width, height } = await new Promise<{
      pixels: Uint8Array;
      width: number;
      height: number;
    }>((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("HEIC decoder exited")));
    });
    return sharp(pixels, {
      raw: { width, height, channels: 4 },
      limitInputPixels: pixelLimit,
    });
  } finally {
    clearTimeout(timeout);
    await worker.terminate();
  }
}

export async function sanitizeImage(file: File) {
  if (file.size <= 0 || file.size > maxUploadBytes) {
    throw new DomainError("Image must be between 1 byte and 100 MB.");
  }
  if (!allowedMimeTypes.has(file.type.toLowerCase())) {
    throw new DomainError("Use a PNG, JPEG, WebP, or HEIC image.");
  }

  const input = Buffer.from(await file.arrayBuffer());
  let metadata: Metadata;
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
    const image = await photoInput(input, metadata);
    const { data, info } = await image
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

export type PublishedPhoto = RenderedPhoto & {
  mimeType: string;
  extension: string;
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
  let metadata: Metadata | undefined;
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
  const animated = !needsHevcDecoder(metadata) && pages > 1;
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
    const image = await photoInput(input, metadata, animated);
    const { data, info } = await image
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
    const encoded: PublishedPhoto = {
      data: new Uint8Array(data),
      width: info.width,
      height,
      mimeType: "image/webp",
      extension: "webp",
    };
    const kept = keptOriginal(input, metadata, edge, data.length);
    const master = kept && (await decodesWhole(kept)) ? kept : encoded;
    return { master, variants: await photoVariants(master.data, info.width) };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("Could not process that image. Try another file.");
  }
}

// Re-encoding cannot improve on its source. When the upload is already a
// format every browser shows, needs no rotation or resizing, and is smaller
// than the WebP, it is published as-is with its metadata removed.
function keptOriginal(
  input: Uint8Array,
  metadata: Metadata,
  edge: number,
  encodedBytes: number,
): PublishedPhoto | null {
  const format = metadata.format as KeepableFormat;
  const width = metadata.width ?? 0;
  const height = metadata.pageHeight ?? metadata.height ?? 0;
  if (
    !Object.hasOwn(keepableMimeTypes, format) ||
    input.length >= encodedBytes ||
    (metadata.orientation ?? 1) !== 1 ||
    metadata.space === "cmyk" ||
    !width ||
    !height ||
    width > edge ||
    height > edge
  )
    return null;
  const data = stripImageMetadata(input, format);
  if (!data || data.length >= encodedBytes) return null;
  return {
    data,
    width,
    height,
    mimeType: keepableMimeTypes[format],
    extension: format === "jpeg" ? "jpg" : format,
  };
}

// The kept file must still decode completely, at the size recorded for it.
async function decodesWhole(photo: PublishedPhoto) {
  try {
    const { pages } = await sharp(photo.data, {
      limitInputPixels: false,
    }).metadata();
    const { info } = await sharp(photo.data, {
      animated: (pages ?? 1) > 1,
      failOn: "error",
      limitInputPixels: false,
    })
      .raw()
      .toBuffer({ resolveWithObject: true });
    return (
      info.width === photo.width &&
      (info.pageHeight ?? info.height) === photo.height
    );
  } catch {
    return false;
  }
}

export async function photoSize(photo: Uint8Array) {
  const { width, height } = await sharp(photo, {
    limitInputPixels: pixelLimit,
  }).metadata();
  if (!width || !height) throw new Error("Could not measure photo.");
  return { width, height };
}
