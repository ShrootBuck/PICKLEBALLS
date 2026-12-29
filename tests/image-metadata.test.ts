import { expect, mock, test } from "bun:test";
import sharp from "sharp";
import { heicPhoto } from "./fixtures/heic";

mock.module("server-only", () => ({}));
const { stripImageMetadata } = await import("@/lib/image-metadata");
const { renderPhoto, sanitizeImage } = await import("@/lib/image");

test("10-bit HEIC decodes on the server for both attachments and profile photos", async () => {
  const { master, variants } = await renderPhoto(heicPhoto, "image/heic");
  expect(master.mimeType).toBe("image/webp");
  expect([master.width, master.height]).toEqual([640, 480]);
  expect(variants.map((item) => [item.width, item.height])).toEqual([
    [480, 360],
  ]);
  const rgb = await sharp(master.data).removeAlpha().raw().toBuffer();
  expect(rgb[2]).toBeGreaterThan(100);
  expect(rgb.at(-3)).toBeGreaterThan(rgb[0] + 100);
  const profile = await sanitizeImage(
    new File([new Uint8Array(heicPhoto)], "profile.heif", {
      type: "image/heif",
    }),
  );
  expect(profile.mimeType).toBe("image/webp");
  expect([profile.width, profile.height]).toEqual([640, 480]);
  await expect(
    renderPhoto(heicPhoto.subarray(0, 48), "image/heic"),
  ).rejects.toThrow();
});

const secret = "40.7128N 74.0060W secret";
const contains = (bytes: Uint8Array, text: string) =>
  Buffer.from(bytes).includes(Buffer.from(text));

// Noise compresses poorly, so a low-quality JPEG of it is smaller than any
// high-quality re-encode: the case where the upload should be kept.
const noise = (width = 640, height = 480) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      // Required by the types; sharp ignores it when noise is set.
      background: "#000",
      noise: { type: "gaussian", mean: 128, sigma: 40 },
    },
  });

async function pixels(bytes: Uint8Array) {
  return sharp(bytes).raw().toBuffer();
}

const withExif = { IFD0: { ImageDescription: secret, Copyright: secret } };

test("JPEG keeps its pixels and color profile and loses EXIF, comments and trailing data", async () => {
  const source = await noise()
    .withExif(withExif)
    .withIccProfile("p3")
    .jpeg({ quality: 40 })
    .toBuffer();
  const trailing = Buffer.concat([source, Buffer.from(secret)]);
  expect(contains(trailing, secret)).toBe(true);
  const stripped = stripImageMetadata(trailing, "jpeg");
  expect(stripped).not.toBeNull();
  if (!stripped) return;
  expect(contains(stripped, secret)).toBe(false);
  expect(contains(stripped, "Exif")).toBe(false);
  expect(contains(stripped, "ICC_PROFILE")).toBe(true);
  expect(Buffer.compare(await pixels(stripped), await pixels(source))).toBe(0);
  expect((await sharp(stripped).metadata()).exif).toBeUndefined();
});

test("progressive JPEG survives intact", async () => {
  const source = await noise()
    .withExif(withExif)
    .jpeg({ quality: 50, progressive: true })
    .toBuffer();
  const stripped = stripImageMetadata(source, "jpeg");
  expect(stripped).not.toBeNull();
  if (!stripped) return;
  expect(contains(stripped, secret)).toBe(false);
  expect(Buffer.compare(await pixels(stripped), await pixels(source))).toBe(0);
});

test("PNG loses text and EXIF chunks", async () => {
  const source = await noise(64, 48).withExif(withExif).png().toBuffer();
  expect(contains(source, secret)).toBe(true);
  const stripped = stripImageMetadata(source, "png");
  expect(stripped).not.toBeNull();
  if (!stripped) return;
  expect(contains(stripped, secret)).toBe(false);
  expect(Buffer.compare(await pixels(stripped), await pixels(source))).toBe(0);
});

test("WebP loses EXIF and its header flag", async () => {
  const source = await noise(64, 48)
    .withExif(withExif)
    .webp({ quality: 50 })
    .toBuffer();
  expect(contains(source, secret)).toBe(true);
  const stripped = stripImageMetadata(source, "webp");
  expect(stripped).not.toBeNull();
  if (!stripped) return;
  expect(contains(stripped, secret)).toBe(false);
  expect(stripped.length).toBe(
    8 + new DataView(stripped.buffer).getUint32(4, true),
  );
  expect(Buffer.compare(await pixels(stripped), await pixels(source))).toBe(0);
});

test("animated GIF keeps every frame and its loop and loses comments", async () => {
  const frames = await Promise.all(
    [0, 120, 240].map((red) =>
      sharp({
        create: {
          width: 32,
          height: 24,
          channels: 3,
          background: { r: red, g: 40, b: 80 },
        },
      })
        .png()
        .toBuffer(),
    ),
  );
  const gif = await sharp(frames, { join: { animated: true } })
    .gif({ loop: 0, delay: 100 })
    .toBuffer();
  // Insert a comment extension right before the first block after the header.
  const packed = gif[10];
  const headerEnd = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0);
  const comment = Buffer.concat([
    Buffer.from([0x21, 0xfe, secret.length]),
    Buffer.from(secret),
    Buffer.from([0]),
  ]);
  const source = Buffer.concat([
    gif.subarray(0, headerEnd),
    comment,
    gif.subarray(headerEnd),
  ]);
  const stripped = stripImageMetadata(source, "gif");
  expect(stripped).not.toBeNull();
  if (!stripped) return;
  expect(contains(stripped, secret)).toBe(false);
  expect(contains(stripped, "NETSCAPE2.0")).toBe(true);
  expect(Buffer.compare(Buffer.from(stripped), gif)).toBe(0);
  const metadata = await sharp(stripped).metadata();
  expect(metadata.pages).toBe(3);
});

test("damaged files are left to the re-encode", () => {
  expect(stripImageMetadata(new Uint8Array([0xff, 0xd8, 0xff]), "jpeg")).toBe(
    null,
  );
  expect(stripImageMetadata(new Uint8Array(20), "png")).toBe(null);
  expect(stripImageMetadata(new TextEncoder().encode("GIF89a"), "gif")).toBe(
    null,
  );
  expect(stripImageMetadata(new TextEncoder().encode("RIFF"), "webp")).toBe(
    null,
  );
});

test("a small upload that needs no changes is published as-is, without metadata", async () => {
  const source = await noise()
    .withExif(withExif)
    .jpeg({ quality: 40 })
    .toBuffer();
  const { master, variants } = await renderPhoto(source, "image/jpeg");
  expect(master.mimeType).toBe("image/jpeg");
  expect(master.extension).toBe("jpg");
  expect(master.data.length).toBeLessThan(source.length);
  expect(contains(master.data, secret)).toBe(false);
  expect([master.width, master.height]).toEqual([640, 480]);
  expect(variants.map((item) => item.width)).toEqual([480]);
});

test("an upload that is larger than its re-encode, or needs rotating, is re-encoded", async () => {
  const large = await noise().png().toBuffer();
  expect((await renderPhoto(large, "image/png")).master.mimeType).toBe(
    "image/webp",
  );
  const rotated = await noise()
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 40 })
    .toBuffer();
  const { master } = await renderPhoto(rotated, "image/jpeg");
  expect(master.mimeType).toBe("image/webp");
  expect([master.width, master.height]).toEqual([480, 640]);
});
