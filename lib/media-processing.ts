import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { queueObjectDeletion } from "@/lib/deletion-storage";
import { DomainError } from "@/lib/errors";
import { photoSize, photoVariants, renderPhoto } from "@/lib/image";
import { maxPhotoBytes } from "@/lib/media-policy";
import {
  type MediaVariant,
  maxVariantAttempts,
  mediaVariants,
  shortSide,
  videoRenditionsFor,
} from "@/lib/media-variants";
import { getPrisma } from "@/lib/prisma";
import {
  copyMedia,
  downloadMedia,
  getMediaBytes,
  mediaDownloadUrl,
  putMedia,
  r2,
} from "@/lib/r2";
import { serializable } from "@/lib/transaction";
import {
  encodeVideo,
  probeVideo,
  smallerVideo,
  videoPoster,
} from "@/lib/video-encoding";

const missing = (error: unknown) =>
  ["NoSuchKey", "NotFound"].includes((error as Error)?.name) ||
  (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
    ?.httpStatusCode === 404;

// Remove outputs that never became referenced. The outbox repeats the delete in
// case storage is briefly unavailable.
async function discard(keys: string[]) {
  if (!keys.length) return;
  const { client, bucket } = r2();
  await serializable(async (tx) => {
    for (const key of keys) await queueObjectDeletion(tx, key);
  });
  await Promise.allSettled(
    keys.map((Key) =>
      client.send(new DeleteObjectCommand({ Bucket: bucket, Key })),
    ),
  );
}

async function uploadVideo(path: string, key: string, signal: AbortSignal) {
  const { client, bucket } = r2();
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    await new Upload({
      client,
      params: {
        Bucket: bucket,
        Key: key,
        Body: createReadStream(path),
        ContentType: "video/mp4",
      },
      partSize: 16 * 1024 * 1024,
      queueSize: 2,
      leavePartsOnError: false,
      abortController: controller,
    }).done();
  } finally {
    signal.removeEventListener("abort", stop);
  }
  const result = await client.send(
    new HeadObjectCommand({ Bucket: bucket, Key: key }),
  );
  if (!result.ContentLength) throw new Error("Encoded video is empty.");
  return result.ContentLength;
}

export async function processVideoMedia(id: string, signal: AbortSignal) {
  const prisma = getPrisma();
  const media = await prisma.mediaUpload.findUniqueOrThrow({ where: { id } });
  if (media.ready) {
    if (media.uploadId) await archiveVideoOriginal(id);
    return;
  }
  if (!media.uploadedAt || !media.mimeType.startsWith("video/"))
    throw new Error("Video upload is incomplete.");
  await prisma.mediaUpload.updateMany({
    where: { id, objectKey: media.objectKey, ready: false },
    data: { processingError: null, progress: 0 },
  });
  const prefix = `media/${id}/${randomUUID()}`;
  const key = `${prefix}/video.mp4`;
  const posterKey = `${prefix}/poster.webp`;
  let published = false;
  const directory = await mkdtemp(join(tmpdir(), "pb-video-"));
  try {
    // One local copy serves the probe, the poster and the encode, and phone
    // recordings with their index at the end need no remote seeking.
    const source = join(directory, "source");
    await downloadMedia(media.objectKey, source, signal);
    const info = await probeVideo(source, signal);
    const poster = await videoPoster(source, info, signal);
    await putMedia(posterKey, poster, "image/webp", signal);
    let lastProgress = -1;
    let lastWrite = 0;
    let progressWrite = Promise.resolve();
    const reportProgress = (progress: number) => {
      if (progress === lastProgress || Date.now() - lastWrite < 2000) return;
      lastProgress = progress;
      lastWrite = Date.now();
      progressWrite = progressWrite
        .then(async () => {
          await prisma.mediaUpload.updateMany({
            where: { id, objectKey: media.objectKey },
            data: { progress },
          });
        })
        .catch(() => {});
    };
    // Faststart needs a seekable output, so the encode lands on worker disk first.
    const output = join(directory, "video.mp4");
    await encodeVideo(source, output, info, signal, (progress) =>
      reportProgress(Math.floor(progress * 0.9)),
    );
    reportProgress(90);
    const chosen = await smallerVideo(source, output, signal);
    const sizeBytes = await uploadVideo(chosen, key, signal);
    // Read the uploaded result before switching the DB pointer or archiving the source.
    const verified = await probeVideo(
      await mediaDownloadUrl(key, "video/mp4", 24 * 3600, true),
      signal,
    );
    if (Math.abs(verified.duration - info.duration) > 2)
      throw new Error(
        "Encoded video is incomplete. Original retained for retry.",
      );
    await progressWrite;
    signal.throwIfAborted();
    const saved = await prisma.mediaUpload.updateMany({
      where: { id, objectKey: media.objectKey, ready: false },
      data: {
        ready: true,
        objectKey: key,
        posterKey,
        mimeType: "video/mp4",
        sizeBytes: BigInt(sizeBytes),
        duration: verified.duration,
        width: verified.width,
        height: verified.height,
        progress: 100,
        processingError: null,
      },
    });
    published = saved.count === 1;
    if (published) await archiveVideoOriginal(id);
  } finally {
    await rm(directory, { recursive: true, force: true });
    if (!published) {
      // A lost DB acknowledgement may mean the update committed. Never delete a referenced result.
      const current = await prisma.mediaUpload.findUnique({
        where: { id },
        select: { objectKey: true },
      });
      if (!current || current.objectKey !== key)
        await discard([key, posterKey]);
    }
  }
}

// Move the upload out of the writable staging area and keep it. It is never
// served; it exists so future encodes can start from the source again.
export async function archiveVideoOriginal(id: string) {
  const prisma = getPrisma();
  const media = await prisma.mediaUpload.findUniqueOrThrow({
    where: { id },
  });
  if (!media.ready || !media.uploadId) return;
  const staging = `staging/${id}`;
  if (!media.originalKey) {
    const originalKey = `originals/${id}/${randomUUID()}`;
    let copied = true;
    try {
      await copyMedia(staging, originalKey);
    } catch (error) {
      // An older worker may already have removed the source.
      if (!missing(error)) throw error;
      copied = false;
    }
    if (copied) {
      const saved = await prisma.mediaUpload.updateMany({
        where: { id, ready: true, originalKey: null },
        data: { originalKey },
      });
      if (!saved.count) await discard([originalKey]);
    }
  }
  const { client, bucket } = r2();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: staging }));
  await prisma.mediaUpload.updateMany({
    where: { id, ready: true },
    data: { uploadId: null },
  });
}

// Turns an uploaded photo into the full-size WebP members open, the smaller
// copies feeds load, and a kept original. Safe to run twice at once: only one
// run publishes and the other removes what it wrote.
export async function processImageMedia(id: string) {
  const prisma = getPrisma();
  const media = await prisma.mediaUpload.findUnique({ where: { id } });
  if (!media || media.ready) return;
  if (!media.mimeType.startsWith("image/"))
    throw new Error("Not a photo upload.");
  if (media.sizeBytes <= 0 || media.sizeBytes > BigInt(maxPhotoBytes))
    throw new DomainError("Image must be between 1 byte and 100 MB.");
  let bytes: Uint8Array;
  try {
    bytes = await getMediaBytes(media.objectKey);
  } catch (error) {
    if (missing(error))
      throw new DomainError("Incomplete upload. Choose the file again.");
    throw error;
  }
  if (BigInt(bytes.length) !== media.sizeBytes)
    throw new DomainError("Incomplete upload. Choose the file again.");
  const photo = await renderPhoto(bytes, media.mimeType);
  const run = randomUUID();
  // Never serve the writable staging key. Fresh immutable keys also make
  // concurrent finalization safe.
  const key = `media/${id}/${run}/photo.${photo.master.extension}`;
  const originalKey = `originals/${id}/${run}`;
  const variants = photo.variants.map((item) => ({
    key: `media/${id}/${run}/w${item.width}.webp`,
    width: item.width,
    height: item.height,
    sizeBytes: item.data.length,
    data: item.data,
  }));
  const written = [key, originalKey, ...variants.map((item) => item.key)];
  let published = false;
  try {
    await putMedia(originalKey, bytes, media.mimeType);
    await putMedia(key, photo.master.data, photo.master.mimeType);
    for (const item of variants)
      await putMedia(item.key, item.data, "image/webp");
    const saved = await prisma.mediaUpload.updateMany({
      where: { id, ready: false, objectKey: media.objectKey },
      data: {
        ready: true,
        objectKey: key,
        mimeType: photo.master.mimeType,
        sizeBytes: photo.master.data.length,
        uploadId: null,
        width: photo.master.width,
        height: photo.master.height,
        originalKey,
        variants: variants.map(({ data: _data, ...item }) => item),
        variantsAt: new Date(),
        processingError: null,
      },
    });
    published = saved.count === 1;
  } finally {
    if (!published) {
      const current = await prisma.mediaUpload.findUnique({
        where: { id },
        select: { objectKey: true },
      });
      if (!current || current.objectKey !== key) await discard(written);
    }
  }
  if (published) await discard([media.objectKey]);
}

// Background work for an already published upload: smaller photo copies for
// uploads that predate them, and lower-resolution copies of a video. Aborting
// (the worker is stopping) keeps finished copies and leaves the rest for the
// next sweep.
export async function processMediaVariants(id: string, signal: AbortSignal) {
  const prisma = getPrisma();
  const media = await prisma.mediaUpload.findUnique({ where: { id } });
  if (
    !media?.ready ||
    media.variantsAt ||
    media.variantAttempts >= maxVariantAttempts
  )
    return;
  const current = { id, objectKey: media.objectKey, variantsAt: null };
  const video = media.mimeType.startsWith("video/");
  if (!video && !media.mimeType.startsWith("image/")) {
    await prisma.mediaUpload.updateMany({
      where: current,
      data: { variantsAt: new Date() },
    });
    return;
  }
  await prisma.mediaUpload.updateMany({
    where: { id },
    data: { variantAttempts: { increment: 1 } },
  });
  try {
    if (!video) {
      const bytes = await getMediaBytes(media.objectKey);
      const size = await photoSize(bytes);
      const run = randomUUID();
      const variants = (await photoVariants(bytes, size.width)).map((item) => ({
        key: `media/${id}/${run}/w${item.width}.webp`,
        width: item.width,
        height: item.height,
        sizeBytes: item.data.length,
        data: item.data,
      }));
      let saved = 0;
      try {
        for (const item of variants)
          await putMedia(item.key, item.data, "image/webp", signal);
        saved = (
          await prisma.mediaUpload.updateMany({
            where: current,
            data: {
              ...size,
              variants: variants.map(({ data: _data, ...item }) => item),
              variantsAt: new Date(),
            },
          })
        ).count;
      } finally {
        if (!saved) await discard(variants.map((item) => item.key));
      }
      return;
    }
    const directory = await mkdtemp(join(tmpdir(), "pb-rendition-"));
    try {
      // The stored size describes the published file after rotation. Without
      // it, measure that file itself rather than guess the source's rotation.
      const known = Boolean(media.width && media.height);
      const source = join(directory, "source");
      await downloadMedia(
        (known && media.originalKey) || media.objectKey,
        source,
        signal,
      );
      const info = await probeVideo(source, signal);
      const size =
        media.width && media.height
          ? { width: media.width, height: media.height }
          : { width: info.width, height: info.height };
      let variants: MediaVariant[] = mediaVariants(media.variants);
      for (const rendition of videoRenditionsFor(size)) {
        if (variants.some((item) => shortSide(item) === rendition.short))
          continue;
        signal.throwIfAborted();
        const output = join(directory, `${rendition.short}.mp4`);
        await encodeVideo(source, output, info, signal, () => {}, rendition);
        const made = await probeVideo(output, signal);
        if (Math.abs(made.duration - info.duration) > 2)
          throw new Error("Rendition is incomplete.");
        const key = `media/${id}/${randomUUID()}/${rendition.short}p.mp4`;
        let saved = 0;
        try {
          const sizeBytes = await uploadVideo(output, key, signal);
          const next = [
            ...variants,
            { key, width: made.width, height: made.height, sizeBytes },
          ];
          saved = (
            await prisma.mediaUpload.updateMany({
              where: current,
              data: { ...size, variants: next },
            })
          ).count;
          if (saved) variants = next;
        } finally {
          if (!saved) await discard([key]);
        }
        if (!saved) return;
        await rm(output, { force: true });
      }
      await prisma.mediaUpload.updateMany({
        where: current,
        data: { ...size, variantsAt: new Date() },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  } catch (error) {
    if (!signal.aborted) throw error;
    // Interrupted by a restart, not failed: do not spend one of the attempts.
    await prisma.mediaUpload.updateMany({
      where: { id, variantAttempts: { gt: 0 } },
      data: { variantAttempts: { decrement: 1 } },
    });
  }
}
