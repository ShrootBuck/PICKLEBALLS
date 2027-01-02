import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CreateMultipartUploadCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { heicPhoto } from "./fixtures/heic";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "").hostname !== "127.0.0.1"
)
  throw new Error("Use bun run test:integration.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { r2 } = await import("@/lib/r2");
const { completeMediaUpload, signMediaPart } = await import(
  "@/lib/media-multipart"
);
const { processImageMedia, processMediaVariants, processVideoMedia } =
  await import("@/lib/media-processing");
const { mediaVariants } = await import("@/lib/media-variants");
const { putMedia } = await import("@/lib/r2");
const sharp = (await import("sharp")).default;
const objects = new Map<string, { bytes: Uint8Array; type: string }>();
const uploads = new Map<string, Map<number, Uint8Array>>();
const { expireOriginals } = await import("@/lib/original-retention");
const { drainObjectDeletions } = await import("@/lib/deletion-storage");
let failOriginalDelete = false;
let failDelete = false;
let failVideoUpload = false;
const xml = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "application/xml" },
  });
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    const key = url.pathname;
    const uploadId = url.searchParams.get("uploadId");
    if (request.method === "POST" && url.searchParams.has("uploads")) {
      const id = randomUUID();
      uploads.set(id, new Map());
      return xml(
        `<InitiateMultipartUploadResult><Bucket>media</Bucket><Key>${key.slice(7)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
      );
    }
    if (request.method === "PUT" && uploadId) {
      const parts = uploads.get(uploadId);
      if (!parts) return xml("<Error><Code>NoSuchUpload</Code></Error>", 404);
      parts.set(
        Number(url.searchParams.get("partNumber")),
        new Uint8Array(await request.arrayBuffer()),
      );
      return new Response(null, { headers: { etag: '"part"' } });
    }
    if (request.method === "GET" && uploadId) {
      const parts = uploads.get(uploadId);
      if (!parts) return xml("<Error><Code>NoSuchUpload</Code></Error>", 404);
      return xml(
        `<ListPartsResult><IsTruncated>false</IsTruncated>${[...parts]
          .sort(([a], [b]) => a - b)
          .map(
            ([part, bytes]) =>
              `<Part><PartNumber>${part}</PartNumber><ETag>"part"</ETag><Size>${bytes.length}</Size></Part>`,
          )
          .join("")}</ListPartsResult>`,
      );
    }
    if (request.method === "POST" && uploadId) {
      const parts = uploads.get(uploadId);
      if (!parts) return xml("<Error><Code>NoSuchUpload</Code></Error>", 404);
      objects.set(key, {
        bytes: Buffer.concat(
          [...parts]
            .sort(([a], [b]) => a - b)
            .map(([, bytes]) => Buffer.from(bytes)),
        ),
        type: "video/mp4",
      });
      uploads.delete(uploadId);
      return xml(
        '<CompleteMultipartUploadResult><ETag>"complete"</ETag></CompleteMultipartUploadResult>',
      );
    }
    const copySource = request.headers.get("x-amz-copy-source");
    if (request.method === "PUT" && copySource) {
      const source = objects.get(`/${decodeURIComponent(copySource)}`);
      if (!source) return xml("<Error><Code>NoSuchKey</Code></Error>", 404);
      objects.set(key, source);
      return xml('<CopyObjectResult><ETag>"copy"</ETag></CopyObjectResult>');
    }
    if (request.method === "PUT") {
      if (failVideoUpload && key.endsWith("/video.mp4"))
        return xml("<Error><Code>AccessDenied</Code></Error>", 403);
      objects.set(key, {
        bytes: new Uint8Array(await request.arrayBuffer()),
        type: request.headers.get("content-type") || "video/mp4",
      });
      return new Response(null, { headers: { etag: '"saved"' } });
    }
    if (request.method === "DELETE") {
      if (
        (failDelete && key.includes("staging/")) ||
        (failOriginalDelete && key.includes("/originals/"))
      )
        return xml("<Error><Code>AccessDenied</Code></Error>", 403);
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const object = objects.get(key);
    if (!object) return xml("<Error><Code>NoSuchKey</Code></Error>", 404);
    const headers = {
      connection: "close",
      "content-type": object.type,
      "content-length": String(object.bytes.length),
      "accept-ranges": "bytes",
    };
    if (request.method === "HEAD") return new Response(null, { headers });
    const range = request.headers.get("range")?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      const start = Number(range[1]),
        end = range[2]
          ? Math.min(Number(range[2]), object.bytes.length - 1)
          : object.bytes.length - 1;
      return new Response(new Uint8Array(object.bytes.slice(start, end + 1)), {
        status: 206,
        headers: {
          ...headers,
          "content-length": String(end - start + 1),
          "content-range": `bytes ${start}-${end}/${object.bytes.length}`,
        },
      });
    }
    return new Response(new Uint8Array(object.bytes), { headers });
  },
});
process.env.PB_TEST_R2_ENDPOINT = `http://127.0.0.1:${server.port}`;
const prisma = getPrisma();
let directory: string;
let bytes: Uint8Array;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "pb-media-integration-"));
  const input = join(directory, "input.mp4");
  expect(
    spawnSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=240x320:rate=12",
      "-t",
      "2",
      "-c:v",
      "libx264",
      input,
    ]).status,
  ).toBe(0);
  bytes = await readFile(input);
});
afterAll(async () => {
  server.stop(true);
  await prisma.$disconnect();
  await rm(directory, { recursive: true, force: true });
});

async function ticket(content: Uint8Array) {
  const id = `v_${randomUUID()}`,
    key = `staging/${id}`;
  const { client, bucket } = r2();
  const { UploadId } = await client.send(
    new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      ContentType: "video/mp4",
    }),
  );
  const media = await prisma.mediaUpload.create({
    data: {
      id,
      ownerId: "encoder-test",
      circleId: "encoder-test",
      mimeType: "video/mp4",
      sizeBytes: content.length,
      objectKey: key,
      uploadId: UploadId,
    },
  });
  await client.send(
    new UploadPartCommand({
      Bucket: bucket,
      Key: key,
      UploadId,
      PartNumber: 1,
      Body: content,
    }),
  );
  return media;
}

test("multipart completion verifies storage, tolerates repeated finalization, and encoding keeps the original out of staging", async () => {
  const media = await ticket(bytes);
  const signed = new URL(await signMediaPart(media, 1));
  expect(signed.searchParams.get("uploadId")).toBe(media.uploadId);
  await expect(signMediaPart(media, 2)).rejects.toThrow("Invalid upload part");
  await completeMediaUpload(media);
  expect(
    Buffer.from(
      objects.get(`/media/${media.objectKey}`)?.bytes ?? new Uint8Array(),
    ).equals(Buffer.from(bytes)),
  ).toBe(true);
  await completeMediaUpload(media);
  await prisma.mediaUpload.update({
    where: { id: media.id },
    data: { uploadedAt: new Date() },
  });
  await processVideoMedia(media.id, new AbortController().signal);
  const encoded = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(encoded.ready).toBe(true);
  expect(encoded.duration).toBeGreaterThan(1.9);
  expect(objects.has(`/media/${encoded.objectKey}`)).toBe(true);
  expect(objects.has(`/media/${encoded.posterKey}`)).toBe(true);
  const stored = Buffer.from(
    objects.get(`/media/${encoded.objectKey}`)?.bytes ?? new Uint8Array(),
  );
  expect(stored.indexOf(Buffer.from("moov"))).toBeLessThan(
    stored.indexOf(Buffer.from("mdat")),
  );
  // The writable staging object is gone; the same bytes are kept privately.
  expect(objects.has(`/media/${media.objectKey}`)).toBe(false);
  expect(encoded.originalKey).toStartWith(`originals/${media.id}/`);
  expect(
    Buffer.from(
      objects.get(`/media/${encoded.originalKey}`)?.bytes ?? new Uint8Array(),
    ).equals(Buffer.from(bytes)),
  ).toBe(true);
  expect([encoded.width, encoded.height]).toEqual([240, 320]);
  expect(encoded.uploadId).toBeNull();
  await processVideoMedia(media.id, new AbortController().signal);
  expect(objects.has(`/media/${encoded.objectKey}`)).toBe(true);
  // Too small for a lower-resolution copy: the background pass just settles it.
  await processMediaVariants(media.id, new AbortController().signal);
  const settled = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(settled.variantsAt).not.toBeNull();
  expect(settled.variants).toEqual([]);
}, 30_000);

test("a failed video upload retains the source and removes unpublished outputs", async () => {
  const media = await ticket(bytes);
  await completeMediaUpload(media);
  await prisma.mediaUpload.update({
    where: { id: media.id },
    data: { uploadedAt: new Date() },
  });
  failVideoUpload = true;
  try {
    await expect(
      processVideoMedia(media.id, new AbortController().signal),
    ).rejects.toThrow();
  } finally {
    failVideoUpload = false;
  }
  const current = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(current.ready).toBe(false);
  expect(objects.has(`/media/${media.objectKey}`)).toBe(true);
  expect(
    [...objects.keys()].some((key) =>
      key.startsWith(`/media/media/${media.id}/`),
    ),
  ).toBe(false);
}, 30_000);

test("invalid media retains its source for retry and never becomes ready", async () => {
  const media = await ticket(new TextEncoder().encode("invalid video"));
  await completeMediaUpload(media);
  await prisma.mediaUpload.update({
    where: { id: media.id },
    data: { uploadedAt: new Date() },
  });
  await expect(
    processVideoMedia(media.id, new AbortController().signal),
  ).rejects.toThrow();
  expect(
    (await prisma.mediaUpload.findUniqueOrThrow({ where: { id: media.id } }))
      .ready,
  ).toBe(false);
  expect(objects.has(`/media/${media.objectKey}`)).toBe(true);
});

test("retry cleans a source left after a failed deletion without deleting or re-encoding the published file", async () => {
  const media = await ticket(bytes);
  await completeMediaUpload(media);
  await prisma.mediaUpload.update({
    where: { id: media.id },
    data: { uploadedAt: new Date() },
  });
  failDelete = true;
  await expect(
    processVideoMedia(media.id, new AbortController().signal),
  ).rejects.toThrow();
  const encoded = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(encoded.ready).toBe(true);
  expect(objects.has(`/media/${media.objectKey}`)).toBe(true);
  failDelete = false;
  await processVideoMedia(media.id, new AbortController().signal);
  const retried = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(retried.objectKey).toBe(encoded.objectKey);
  expect(objects.has(`/media/${media.objectKey}`)).toBe(false);
  // The retry reuses the original it already kept rather than copying again.
  expect(retried.originalKey).toBe(encoded.originalKey);
  expect(objects.has(`/media/${retried.originalKey}`)).toBe(true);
  expect(
    [...objects.keys()].filter((key) =>
      key.startsWith(`/media/originals/${media.id}/`),
    ),
  ).toHaveLength(1);
}, 30_000);

test("a large video gets a smaller rendition from its original, and an interruption costs no attempt", async () => {
  const large = join(directory, "large.mp4");
  expect(
    spawnSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=1100x880:rate=5",
      "-t",
      "2",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      large,
    ]).status,
  ).toBe(0);
  const media = await ticket(await readFile(large));
  await completeMediaUpload(media);
  await prisma.mediaUpload.update({
    where: { id: media.id },
    data: { uploadedAt: new Date() },
  });
  await processVideoMedia(media.id, new AbortController().signal);
  await prisma.mediaUpload.update({
    where: { id: media.id },
    data: { expireOriginal: true, claimed: true },
  });
  const stopped = new AbortController();
  stopped.abort();
  await processMediaVariants(media.id, stopped.signal);
  const interrupted = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(interrupted.variantsAt).toBeNull();
  expect(interrupted.variantAttempts).toBe(0);
  const later = new Date(Date.now() + 48 * 3600000);
  expect(await expireOriginals(later)).toBe(0);
  expect(objects.has(`/media/${interrupted.originalKey}`)).toBe(true);
  await processMediaVariants(media.id, new AbortController().signal);
  const done = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(done.variantsAt).not.toBeNull();
  expect(done.variantAttempts).toBe(1);
  const variants = mediaVariants(done.variants);
  expect(variants.map((item) => [item.width, item.height])).toEqual([
    [900, 720],
  ]);
  expect(variants[0].key).toStartWith(`media/${media.id}/`);
  expect(objects.get(`/media/${variants[0].key}`)?.bytes.length).toBe(
    variants[0].sizeBytes,
  );
  // The full-quality file is untouched.
  expect(done.objectKey).toEndWith("/video.mp4");
  expect([done.width, done.height]).toEqual([1100, 880]);
  const path = `/media/${variants[0].key}`;
  const copy = objects.get(path);
  if (!copy) throw new Error("Missing fixture");
  objects.delete(path);
  expect(await expireOriginals(later)).toBe(0);
  objects.set(path, copy);
  expect(await expireOriginals(later)).toBe(1);
  expect(
    await prisma.objectDeletion.count({
      where: { key: done.originalKey ?? "", prefix: false },
    }),
  ).toBe(1);
}, 60_000);

async function photoTicket(content: Uint8Array, mimeType = "image/png") {
  const id = `i_${randomUUID()}`;
  const key = `staging/${id}/${randomUUID()}`;
  await putMedia(key, content, mimeType);
  return prisma.mediaUpload.create({
    data: {
      id,
      ownerId: "encoder-test",
      circleId: "encoder-test",
      mimeType,
      sizeBytes: content.length,
      objectKey: key,
    },
  });
}
const photo = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 3, background: "#3a7" },
  })
    .png()
    .toBuffer();

test("HEIC keeps the exact private original and publishes WebP with a smaller copy", async () => {
  const media = await photoTicket(heicPhoto, "image/heic");
  await processImageMedia(media.id);
  const ready = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(ready.ready).toBe(true);
  expect(ready.mimeType).toBe("image/webp");
  expect([ready.width, ready.height]).toEqual([640, 480]);
  expect(mediaVariants(ready.variants).map((v) => v.width)).toEqual([480]);
  expect(ready.originalKey).toStartWith(`originals/${media.id}/`);
  const original = objects.get(`/media/${ready.originalKey}`);
  expect(original?.type).toBe("image/heic");
  expect(heicPhoto.equals(original?.bytes ?? new Uint8Array())).toBe(true);
  expect(objects.has(`/media/${media.objectKey}`)).toBe(false);
});

test("a photo is published full size with smaller copies and its original kept", async () => {
  const content = await photo(3000, 2000);
  const media = await photoTicket(content);
  await processImageMedia(media.id);
  const ready = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(ready.ready).toBe(true);
  expect(ready.mimeType).toBe("image/webp");
  expect([ready.width, ready.height]).toEqual([3000, 2000]);
  expect(ready.objectKey).toStartWith(`media/${media.id}/`);
  expect(ready.variantsAt).not.toBeNull();
  const variants = mediaVariants(ready.variants);
  expect(variants.map((item) => [item.width, item.height])).toEqual([
    [480, 320],
    [1280, 853],
  ]);
  for (const item of [ready.objectKey, ...variants.map((v) => v.key)])
    expect(
      (await sharp(objects.get(`/media/${item}`)?.bytes).metadata()).format,
    ).toBe("webp");
  expect(
    Buffer.from(
      objects.get(`/media/${ready.originalKey}`)?.bytes ?? new Uint8Array(),
    ).equals(content),
  ).toBe(true);
  expect(objects.get(`/media/${ready.originalKey}`)?.type).toBe("image/png");
  expect(objects.has(`/media/${media.objectKey}`)).toBe(false);
  // A second run (the web fallback racing the worker) changes nothing.
  const count = objects.size;
  await processImageMedia(media.id);
  expect(objects.size).toBe(count);
});

test("a GIF stays animated, at a capped size, in the full photo and its copies", async () => {
  const path = join(directory, `${randomUUID()}.gif`);
  const made = spawnSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=1600x900:rate=10:duration=1",
    path,
  ]);
  expect(made.status).toBe(0);
  const content = new Uint8Array(await readFile(path));
  const media = await photoTicket(content, "image/gif");
  await processImageMedia(media.id);
  const ready = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id: media.id },
  });
  expect(ready.mimeType).toBe("image/webp");
  expect([ready.width, ready.height]).toEqual([1280, 720]);
  const variants = mediaVariants(ready.variants);
  expect(variants.map((item) => [item.width, item.height])).toEqual([
    [480, 270],
  ]);
  for (const item of [ready.objectKey, ...variants.map((v) => v.key)]) {
    const metadata = await sharp(objects.get(`/media/${item}`)?.bytes, {
      animated: true,
    }).metadata();
    expect(metadata.format).toBe("webp");
    expect(metadata.pages).toBe(10);
  }
  expect(objects.get(`/media/${ready.originalKey}`)?.type).toBe("image/gif");
});

test("an unreadable photo is refused and leaves nothing published", async () => {
  const media = await photoTicket(new TextEncoder().encode("not a photo"));
  await expect(processImageMedia(media.id)).rejects.toThrow(
    "Could not read that image",
  );
  expect(
    (await prisma.mediaUpload.findUniqueOrThrow({ where: { id: media.id } }))
      .ready,
  ).toBe(false);
  expect(
    [...objects.keys()].some(
      (key) =>
        key.startsWith(`/media/media/${media.id}/`) ||
        key.startsWith(`/media/originals/${media.id}/`),
    ),
  ).toBe(false);
});

test("a photo published before smaller copies existed gets them in the background", async () => {
  const id = `i_${randomUUID()}`;
  const key = `media/${id}/${randomUUID()}`;
  const master = await sharp(await photo(2048, 1536))
    .webp()
    .toBuffer();
  await putMedia(key, master, "image/webp");
  await prisma.mediaUpload.create({
    data: {
      id,
      ownerId: "encoder-test",
      circleId: "encoder-test",
      mimeType: "image/webp",
      sizeBytes: master.length,
      objectKey: key,
      ready: true,
      claimed: true,
    },
  });
  await processMediaVariants(id, new AbortController().signal);
  const done = await prisma.mediaUpload.findUniqueOrThrow({ where: { id } });
  expect(done.objectKey).toBe(key);
  expect(done.originalKey).toBeNull();
  expect([done.width, done.height]).toEqual([2048, 1536]);
  expect(mediaVariants(done.variants).map((item) => item.width)).toEqual([
    480, 1280,
  ]);
  expect(done.variantsAt).not.toBeNull();
});

test("multipart finalization rejects a wrong size and closed uploads cannot obtain new chunk URLs", async () => {
  const media = await ticket(bytes);
  await expect(
    completeMediaUpload({ ...media, sizeBytes: media.sizeBytes + BigInt(1) }),
  ).rejects.toThrow("chunks are missing");
  expect(objects.has(`/media/${media.objectKey}`)).toBe(false);
  await expect(
    signMediaPart({ ...media, uploadedAt: new Date() }, 1),
  ).rejects.toThrow("closed");
  await expect(
    signMediaPart({ ...media, createdAt: new Date(0) }, 1),
  ).rejects.toThrow("closed");
});

test("source expiry protects existing and unclaimed photos, checks bytes and retries after restart", async () => {
  const content = await photo(600, 400);
  const old = await photoTicket(content);
  const fresh = await photoTicket(content);
  await prisma.mediaUpload.update({
    where: { id: old.id },
    data: { claimed: true },
  });
  await prisma.mediaUpload.update({
    where: { id: fresh.id },
    data: { expireOriginal: true },
  });
  await processImageMedia(old.id);
  await processImageMedia(fresh.id);
  const load = (id: string) =>
    prisma.mediaUpload.findUniqueOrThrow({ where: { id } });
  const original = (await load(old.id)).originalKey;
  const ready = await load(fresh.id);
  if (!ready.variantsAt || !ready.originalKey || !original)
    throw new Error("Missing fixture");
  const due = new Date(ready.variantsAt.getTime() + 86400000);
  expect(await expireOriginals(due)).toBe(0);
  await prisma.mediaUpload.update({
    where: { id: fresh.id },
    data: { claimed: true },
  });
  expect(await expireOriginals(new Date(due.getTime() - 1))).toBe(0);
  const path = `/media/${ready.objectKey}`;
  const master = objects.get(path);
  if (!master) throw new Error("Missing master");
  objects.set(path, { ...master, bytes: master.bytes.slice(0, 2) });
  expect(await expireOriginals(due)).toBe(0);
  expect((await load(fresh.id)).originalKey).toBe(ready.originalKey);
  objects.set(path, master);
  expect(await expireOriginals(due)).toBe(1);
  expect(await expireOriginals(due)).toBe(0);
  expect((await load(fresh.id)).originalKey).toBeNull();
  const key = ready.originalKey;
  failOriginalDelete = true;
  try {
    await drainObjectDeletions(due);
  } finally {
    failOriginalDelete = false;
  }
  expect(objects.has(`/media/${key}`)).toBe(true);
  const job = await prisma.objectDeletion.findUniqueOrThrow({ where: { key } });
  expect(job.attempts).toBe(1);
  await drainObjectDeletions(job.nextAttemptAt);
  expect(objects.has(`/media/${key}`)).toBe(false);
  expect(objects.has(path)).toBe(true);
  expect(objects.has(`/media/${original}`)).toBe(true);
  expect((await load(old.id)).originalKey).toBe(original);
});
