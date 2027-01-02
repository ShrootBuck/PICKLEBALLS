import { z } from "zod";
import { timelapseSchema } from "@/lib/timelapse-policy";

// Stored proof photos (including App Review samples) are read-only media.
export const proofPhotoPrefix = "proof_";
export function postMediaIds(
  ids: string[],
  image?: { proofId: string } | null,
) {
  return !ids.length && image ? [proofPhotoPrefix + image.proofId] : ids;
}

export const maxMediaCount = 10;
export const maxPhotoBytes = 100 * 1024 * 1024;
export const maxVideoBytes = 10 * 1024 ** 3;
export const mediaSizeHint = `Photos up to ${maxPhotoBytes / 1024 ** 2} MB, videos up to ${maxVideoBytes / 1024 ** 3} GB.`;
export const mediaHint = `Up to ${maxMediaCount} files. ${mediaSizeHint}`;
export const mediaPartBytes = 8 * 1024 * 1024;
export const uploadLifetimeMs = 24 * 60 * 60 * 1000;
export const mediaIdsSchema = z
  .array(z.string().regex(/^[iv]_[a-f0-9-]{36}$/))
  .max(maxMediaCount)
  .refine((ids) => new Set(ids).size === ids.length, "Duplicate attachments.");
export const uploadTicketSchema = z
  .strictObject({
    mimeType: z.enum([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/heic",
      "image/heif",
      "image/gif",
      "video/mp4",
      "video/webm",
      "video/quicktime",
      "video/x-matroska",
      "video/x-msvideo",
      "video/x-m4v",
      "video/mpeg",
      "video/mp2t",
    ]),
    sizeBytes: z.number().int().positive(),
    // Only the Expo app sends this, for videos it recorded as timelapses.
    timelapse: timelapseSchema.optional(),
  })
  .refine(
    (v) => !v.timelapse || v.mimeType.startsWith("video/"),
    "Only videos can be timelapses.",
  )
  .refine(
    (v) =>
      v.sizeBytes <=
      (v.mimeType.startsWith("video/") ? maxVideoBytes : maxPhotoBytes),
    mediaSizeHint,
  );

export function mediaMimeType(file: Pick<File, "name" | "type">) {
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (
    (!file.type || file.type === "application/octet-stream") &&
    (extension === "heic" || extension === "heif")
  )
    return `image/${extension}`;
  const types: Record<string, string> = {
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    mkv: "video/x-matroska",
    avi: "video/x-msvideo",
    m4v: "video/x-m4v",
    mpg: "video/mpeg",
    mpeg: "video/mpeg",
    ts: "video/mp2t",
  };
  return types[extension ?? ""] ?? file.type.toLowerCase();
}
