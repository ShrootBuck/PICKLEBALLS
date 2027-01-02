import { randomUUID } from "node:crypto";
import {
  AbortMultipartUploadCommand,
  CreateMultipartUploadCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { jsonError, readJson } from "@/lib/api";
import { queueObjectDeletion } from "@/lib/deletion-storage";
import { deletionMembership } from "@/lib/deletions";
import { DomainError } from "@/lib/errors";
import { mediaPartBytes, uploadTicketSchema } from "@/lib/media-policy";
import { usesLocalWorker } from "@/lib/queue";
import { r2 } from "@/lib/r2";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { timelapseFromClient } from "@/lib/timelapse-policy";
import { serializable } from "@/lib/transaction";
export const runtime = "nodejs";
async function handlePOST(request: Request) {
  if (!hasSameOrigin(request))
    return Response.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const parsed = uploadTicketSchema.safeParse(await readJson(request));
    if (!parsed.success)
      throw new DomainError(
        "Choose a supported attachment within the size limit.",
      );
    await limitAction(auth.session.user.id, "media-uploads", 30, 600_000);
    const { mimeType, sizeBytes, timelapse: reported } = parsed.data;
    const timelapse = reported ? timelapseFromClient(reported) : null;
    if (reported && !timelapse)
      throw new DomainError("This timelapse session doesn't add up.");
    const video = mimeType.startsWith("video/");
    const id = `${video ? "v" : "i"}_${randomUUID()}`;
    const { client, publicClient, bucket } = r2();
    const key = video ? `staging/${id}` : `staging/${id}/${randomUUID()}`;
    if (video && !usesLocalWorker())
      throw new DomainError(
        "Video processing is unavailable. Try again shortly.",
        503,
      );
    const multipart = video
      ? await client.send(
          new CreateMultipartUploadCommand({
            Bucket: bucket,
            Key: key,
            ContentType: mimeType,
          }),
        )
      : null;
    if (video && !multipart?.UploadId)
      throw new Error("Could not start multipart upload.");
    const url = video
      ? undefined
      : await getSignedUrl(
          publicClient,
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            ContentType: mimeType,
            ContentLength: sizeBytes,
          }),
          { expiresIn: 600 },
        );
    try {
      await serializable(async (tx) => {
        await deletionMembership(
          tx,
          auth.session.user.id,
          auth.membership.circleId,
        );
        await tx.mediaUpload.create({
          data: {
            id,
            ownerId: auth.session.user.id,
            circleId: auth.membership.circleId,
            mimeType,
            sizeBytes,
            ...(timelapse ? { timelapse } : null),
            objectKey: key,
            expireOriginal: true,
            uploadId: multipart?.UploadId,
          },
        });
      });
    } catch (error) {
      if (video && multipart?.UploadId) {
        await client.send(
          new AbortMultipartUploadCommand({
            Bucket: bucket,
            Key: key,
            UploadId: multipart.UploadId,
          }),
        );
      } else {
        await serializable((tx) =>
          queueObjectDeletion(tx, key, false, multipart?.UploadId),
        );
      }
      throw error;
    }
    return Response.json({
      id,
      url,
      partSize: video ? mediaPartBytes : undefined,
    });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = handlePOST;
