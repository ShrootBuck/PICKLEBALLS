// Lossless metadata removal, so an upload can be served as-is when that is
// smaller than re-encoding it. Every function returns null for anything it does
// not fully understand; the caller then publishes the re-encoded copy instead.
// Pixel data is never touched, only the segments that carry location, camera
// details, comments and embedded thumbnails are dropped.

export type KeepableFormat = "jpeg" | "png" | "gif" | "webp";

export const keepableMimeTypes: Record<KeepableFormat, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
};

export function stripImageMetadata(bytes: Uint8Array, format: KeepableFormat) {
  try {
    if (format === "jpeg") return stripJpeg(bytes);
    if (format === "png") return stripPng(bytes);
    if (format === "gif") return stripGif(bytes);
    return stripWebp(bytes);
  } catch {
    return null;
  }
}

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

// Baseline, extended and progressive Huffman JPEGs. Arithmetic, lossless and
// hierarchical variants are valid JPEG but browsers do not reliably decode them.
const decodableFrames = new Set([0xc0, 0xc1, 0xc2]);
const unsupportedFrames = new Set([
  0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf,
]);

// Keeps JFIF (APP0), the color profile (APP2 ICC_PROFILE) and Adobe's color
// transform flag (APP14). Drops EXIF and XMP (APP1), every other APPn, comments
// and anything after the end of the image, such as gain maps and MPF pages.
function stripJpeg(b: Uint8Array) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts = [b.subarray(0, 2)];
  let frame = false;
  let i = 2;
  let scan = false;
  while (i < b.length) {
    if (scan) {
      // Entropy-coded data runs until a marker other than stuffing or a restart.
      const start = i;
      while (
        i + 1 < b.length &&
        !(
          b[i] === 0xff &&
          b[i + 1] !== 0x00 &&
          b[i + 1] !== 0xff &&
          !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7)
        )
      )
        i++;
      if (i + 1 >= b.length) return null;
      parts.push(b.subarray(start, i));
      scan = false;
      continue;
    }
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd9) {
      if (!frame) return null;
      parts.push(b.subarray(i, i + 2));
      return concat(parts);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return null;
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (end < i + 4 || end > b.length) return null;
    if (unsupportedFrames.has(marker)) return null;
    if (decodableFrames.has(marker)) frame = true;
    const app = marker >= 0xe0 && marker <= 0xef;
    const keep =
      (!app && marker !== 0xfe) ||
      marker === 0xe0 ||
      (marker === 0xe2 && ascii(b, i + 4, 12) === "ICC_PROFILE\0") ||
      (marker === 0xee && ascii(b, i + 4, 5) === "Adobe");
    if (keep) parts.push(b.subarray(i, end));
    if (marker === 0xda) {
      if (!frame) return null;
      scan = true;
    }
    i = end;
  }
  return null;
}

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngMetadata = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function stripPng(b: Uint8Array) {
  if (!pngSignature.every((value, index) => b[index] === value)) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const end = i + 12 + view.getUint32(i);
    if (end > b.length) return null;
    const type = ascii(b, i + 4, 4);
    if (!pngMetadata.has(type)) parts.push(b.subarray(i, end));
    if (type === "IEND") return concat(parts);
    i = end;
  }
  return null;
}

function skipSubBlocks(b: Uint8Array, i: number) {
  while (i < b.length && b[i] !== 0) i += b[i] + 1;
  if (i >= b.length) throw new Error("Truncated GIF.");
  return i + 1;
}

// Keeps frames, timing (graphic control) and the loop count. Drops comments and
// every other application block, such as XMP.
function stripGif(b: Uint8Array) {
  const signature = ascii(b, 0, 6);
  if (signature !== "GIF87a" && signature !== "GIF89a") return null;
  let i = 13;
  if (b[10] & 0x80) i += 3 * 2 ** ((b[10] & 7) + 1);
  const parts = [b.subarray(0, i)];
  let image = false;
  while (i < b.length) {
    const start = i;
    if (b[i] === 0x3b) {
      if (!image) return null;
      parts.push(b.subarray(i, i + 1));
      return concat(parts);
    }
    if (b[i] === 0x2c) {
      if (i + 10 > b.length) return null;
      const packed = b[i + 9];
      i += 10;
      if (packed & 0x80) i += 3 * 2 ** ((packed & 7) + 1);
      i = skipSubBlocks(b, i + 1);
      parts.push(b.subarray(start, i));
      image = true;
      continue;
    }
    if (b[i] !== 0x21 || i + 2 > b.length) return null;
    const label = b[i + 1];
    i = skipSubBlocks(b, i + 2);
    const application = ascii(b, start + 3, 11);
    const keep =
      label === 0xf9 ||
      label === 0x01 ||
      (label === 0xff &&
        b[start + 2] === 11 &&
        (application === "NETSCAPE2.0" || application === "ANIMEXTS1.0"));
    if (keep) parts.push(b.subarray(start, i));
  }
  return null;
}

// Drops the EXIF and XMP chunks and clears their flags in the extended header.
function stripWebp(b: Uint8Array) {
  if (ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const riffEnd = 8 + view.getUint32(4, true);
  if (riffEnd > b.length) return null;
  const parts: Uint8Array[] = [];
  let image = false;
  let i = 12;
  while (i + 8 <= riffEnd) {
    const type = ascii(b, i, 4);
    const size = view.getUint32(i + 4, true);
    const end = i + 8 + size + (size & 1);
    if (end > riffEnd) return null;
    if (type === "VP8 " || type === "VP8L" || type === "ANMF") image = true;
    if (type === "VP8X") {
      const chunk = b.slice(i, end);
      chunk[8] &= ~(0x08 | 0x04);
      parts.push(chunk);
    } else if (type !== "EXIF" && type !== "XMP ") {
      parts.push(b.subarray(i, end));
    }
    i = end;
  }
  if (!image || i !== riffEnd) return null;
  const body = concat(parts);
  const header = new Uint8Array(12);
  header.set(b.subarray(0, 12));
  new DataView(header.buffer).setUint32(4, body.length + 4, true);
  return concat([header, body]);
}
