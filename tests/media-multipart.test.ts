import { expect, mock, test } from "bun:test";
import {
  CompleteMultipartUploadCommand,
  HeadObjectCommand,
  ListPartsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { MediaUpload } from "@/generated/prisma/client";
import { maxVideoBytes, mediaPartBytes } from "@/lib/media-policy";

test("a 10 GB video resumes and completes across two S3 part pages", async () => {
  const client = new S3Client({ region: "auto" });
  const media = {
    sizeBytes: BigInt(maxVideoBytes),
    objectKey: "video",
    uploadId: "upload",
    createdAt: new Date(),
  } as MediaUpload;
  const parts = Array.from({ length: 1280 }, (_, i) => ({
    PartNumber: i + 1,
    Size: mediaPartBytes,
    ETag: String(i + 1),
  }));
  let sealed = false;
  const send = async (command: unknown) => {
    if (command instanceof HeadObjectCommand) {
      if (!sealed) throw Object.assign(new Error(), { name: "NotFound" });
      return { ContentLength: maxVideoBytes };
    }
    if (command instanceof ListPartsCommand) {
      return command.input.PartNumberMarker === "1000"
        ? { Parts: parts.slice(1000) }
        : {
            Parts: parts.slice(0, 1000),
            IsTruncated: true,
            NextPartNumberMarker: "1000",
          };
    }
    if (command instanceof CompleteMultipartUploadCommand) {
      expect(command.input.MultipartUpload?.Parts).toEqual(
        parts.map(({ PartNumber, ETag }) => ({ PartNumber, ETag })),
      );
      sealed = true;
      return {};
    }
    throw new Error("Unexpected storage command");
  };
  Object.assign(client, { send });
  mock.module("@/lib/r2", () => ({ r2: () => ({ client, bucket: "test" }) }));
  const { mediaUploadProgress, completeMediaUpload } = await import(
    "@/lib/media-multipart"
  );
  expect((await mediaUploadProgress(media)).parts).toHaveLength(1280);
  parts[1279].Size--;
  await expect(completeMediaUpload(media)).rejects.toThrow("missing");
  parts[1279].Size++;
  await completeMediaUpload(media);
  expect(sealed).toBe(true);
});
