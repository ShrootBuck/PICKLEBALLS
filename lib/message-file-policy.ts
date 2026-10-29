import { z } from "zod";
import { mediaMimeType, uploadTicketSchema } from "@/lib/media-policy";

export const maxMessageFiles = 10;
export const maxMessageFileBytes = 1024 ** 3;
export const messageMediaIdsSchema = z
  .array(z.string().regex(/^[ivf]_[a-f0-9-]{36}$/))
  .max(maxMessageFiles)
  .refine((ids) => new Set(ids).size === ids.length, "Duplicate attachments.");
export const messageUploadSchema = z.object({
  uploadKey: z.string().uuid(),
  directConversationId: z.string().min(1).max(100),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().max(255),
  sizeBytes: z.number().int().positive().max(maxMessageFileBytes),
});
export function messageFileType(file: Pick<File, "name" | "type" | "size">) {
  // .ts is commonly source code in messages, not an MPEG transport stream.
  if (/\.ts$/i.test(file.name) && !file.type.startsWith("video/"))
    return "application/octet-stream";
  const mimeType = mediaMimeType(file);
  return uploadTicketSchema.safeParse({ mimeType, sizeBytes: file.size })
    .success
    ? mimeType
    : "application/octet-stream";
}
export function safeFileName(name: string) {
  return (
    name
      // biome-ignore lint/suspicious/noControlCharactersInRegex: remove control characters from untrusted download filenames
      .replace(/[\x00-\x1f\x7f/\\\u202a-\u202e\u2066-\u2069]/g, "_")
      .trim()
      .slice(0, 255) || "attachment"
  );
}
export function fileSize(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}
export type SavedMessageFile = {
  name: string;
  size: number;
  lastModified: number;
  uploadKey: string;
};
