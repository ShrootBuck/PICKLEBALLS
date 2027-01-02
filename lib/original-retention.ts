import { HeadObjectCommand } from "@aws-sdk/client-s3";
import type { MediaUpload } from "@/generated/prisma/client";
import {
  mediaVariants,
  photoWidthsFor,
  shortSide,
  videoRenditionsFor,
} from "@/lib/media-variants";
import { getPrisma } from "@/lib/prisma";
import { r2 } from "@/lib/r2";

const graceMs = 24 * 60 * 60 * 1000;

// Verify the immutable published objects outside the transaction. Never
// release the source if a required rendition is absent or truncated.
async function complete(media: MediaUpload) {
  const { id, width, height, objectKey, posterKey, mimeType, variants } = media;
  if (!width || !height || !Array.isArray(variants)) return false;
  const copies = mediaVariants(variants);
  if (copies.length !== variants.length) return false;
  const files: [string, bigint?][] = [[objectKey, media.sizeBytes]];
  if (mimeType.startsWith("video/")) {
    if (
      !posterKey ||
      videoRenditionsFor({ width, height }).some(
        ({ short }) => !copies.some((copy) => shortSide(copy) === short),
      )
    )
      return false;
    files.push([posterKey]);
  } else if (
    !mimeType.startsWith("image/") ||
    photoWidthsFor(width).some((w) => !copies.some((copy) => copy.width === w))
  )
    return false;
  for (const copy of copies) files.push([copy.key, BigInt(copy.sizeBytes)]);
  const { client, bucket } = r2();
  for (const [key, size] of files) {
    if (!key.startsWith(`media/${id}/`)) return false;
    const head = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (
      !head.ContentLength ||
      (size !== undefined && BigInt(head.ContentLength) !== size)
    )
      return false;
  }
  return true;
}

export async function expireOriginals(now = new Date()) {
  const db = getPrisma();
  const eligible = {
    expireOriginal: true,
    claimed: true,
    ready: true,
    processingError: null,
    pendingProofId: null,
    uploadId: null,
    circleId: { not: null },
    originalKey: { not: null },
    variantsAt: { lte: new Date(now.getTime() - graceMs) },
  };
  let after = "";
  let queued = 0;
  let retained = 0;
  for (;;) {
    const batch = await db.mediaUpload.findMany({
      where: { ...eligible, id: { gt: after } },
      orderBy: { id: "asc" },
      take: 50,
    });
    if (!batch.length) break;
    for (const media of batch) {
      after = media.id;
      const { id, originalKey, variants } = media;
      if (
        !originalKey?.startsWith(`originals/${id}/`) ||
        !Array.isArray(variants) ||
        !(await complete(media).catch(() => false))
      ) {
        retained++;
        continue;
      }
      // Recheck the exact snapshot. A restart either leaves the source
      // referenced or a durable, single-key delete queued, never a gap.
      queued += await db.$transaction(async (tx) => {
        const result = await tx.mediaUpload.updateMany({
          where: {
            ...eligible,
            id,
            originalKey,
            objectKey: media.objectKey,
            posterKey: media.posterKey,
            variantsAt: media.variantsAt,
            variants: { equals: variants },
            width: media.width,
            height: media.height,
            mimeType: media.mimeType,
            sizeBytes: media.sizeBytes,
          },
          data: { originalKey: null },
        });
        // No late writers for this private, immutable key. Retry failures
        // through the normal outbox, but finish on the first successful delete.
        if (result.count)
          await tx.objectDeletion.create({
            data: { key: originalKey, nextAttemptAt: now, retryUntil: now },
          });
        return result.count;
      });
    }
  }
  if (retained)
    console.warn(`Kept ${retained} originals pending output verification.`);
  return queued;
}
