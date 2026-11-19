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
import { requireDirectConversation } from "@/lib/direct-messages";
import { DomainError } from "@/lib/errors";
import { mediaPartBytes, uploadTicketSchema } from "@/lib/media-policy";
import {
  maxMessageFileBytes,
  messageFileType,
  messageUploadSchema,
  safeFileName,
} from "@/lib/message-file-policy";
import { getPrisma } from "@/lib/prisma";
import { usesLocalWorker } from "@/lib/queue";
import { r2 } from "@/lib/r2";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { timelapseFromClient } from "@/lib/timelapse-policy";
import { serializable } from "@/lib/transaction";
import {
  checkMessageUploadBudget,
  reserveMessageUpload,
} from "@/lib/upload-budget";

export const runtime = "nodejs";
async function handlePOST(request: Request) {
  if (!hasSameOrigin(request))
    return Response.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const body = await readJson(request);
    const messageInput = messageUploadSchema.safeParse(body);
    if (
      body &&
      typeof body === "object" &&
      ("uploadKey" in body || "fileName" in body) &&
      !messageInput.success
    )
      throw new DomainError(
        "Attach nonempty files up to 1 GB with a valid filename.",
      );
    const parsed = messageInput.success
      ? messageInput
      : uploadTicketSchema.safeParse(body);
    if (!parsed.success)
      throw new DomainError(
        "Choose a supported attachment within the size limit (1 GB per message file).",
      );
    const { directConversationId } = parsed.data;
    if (directConversationId)
      return Response.json(
        { error: "Messaging has been retired." },
        { status: 410 },
      );
    if (directConversationId && parsed.data.sizeBytes > maxMessageFileBytes)
      throw new DomainError("Message files must be at most 1 GB.");
    await limitAction(
      auth.session.user.id,
      directConversationId ? "message-upload-requests" : "media-uploads",
      directConversationId ? 300 : 30,
      600_000,
    );
    // Check access before allocating any storage resources.
    if (directConversationId)
      await requireDirectConversation(
        getPrisma(),
        directConversationId,
        auth.session.user.id,
      );
    const fileName = messageInput.success
      ? safeFileName(messageInput.data.fileName)
      : undefined;
    const mimeType = messageInput.success
      ? messageFileType({
          name: fileName ?? "attachment",
          type: messageInput.data.mimeType,
          size: messageInput.data.sizeBytes,
        })
      : parsed.data.mimeType;
    const input = { mimeType, sizeBytes: parsed.data.sizeBytes, fileName };
    const reported =
      !messageInput.success && "timelapse" in parsed.data
        ? parsed.data.timelapse
        : undefined;
    const timelapse = reported ? timelapseFromClient(reported) : null;
    if (reported && !timelapse)
      throw new DomainError("This timelapse session doesn't add up.");
    const generic = mimeType === "application/octet-stream";
    const video = mimeType.startsWith("video/");
    const id = `${generic ? "f" : video ? "v" : "i"}_${messageInput.success ? messageInput.data.uploadKey : randomUUID()}`;
    const existingTicket = async () => {
      const existing = await getPrisma().mediaUpload.findUnique({
        where: { id },
      });
      if (
        existing &&
        (existing.ownerId !== auth.session.user.id ||
          existing.directConversationId !== directConversationId)
      )
        throw new DomainError("Upload not found.", 404);
      return existing;
    };
    const ticketResponse = (ticket: {
      id: string;
      ready: boolean;
      uploadedAt: Date | null;
    }) =>
      Response.json({
        id: ticket.id,
        partSize: mediaPartBytes,
        finalized: ticket.ready || Boolean(ticket.uploadedAt),
      });
    if (messageInput.success) {
      const existing = await existingTicket();
      if (existing) return ticketResponse(existing);
    }
    if (directConversationId)
      await checkMessageUploadBudget(
        getPrisma(),
        auth.session.user.id,
        input.sizeBytes,
      );
    const { client, publicClient, bucket } = r2();
    const key = video ? `staging/${id}` : `staging/${id}/${randomUUID()}`;
    const chunked = video || Boolean(directConversationId);
    if (video && !usesLocalWorker())
      throw new DomainError(
        "Video processing is unavailable. Try again shortly.",
        503,
      );
    const multipart = chunked
      ? await client.send(
          new CreateMultipartUploadCommand({
            Bucket: bucket,
            Key: key,
            ContentType: input.mimeType,
          }),
        )
      : null;
    if (chunked && !multipart?.UploadId)
      throw new Error("Could not start multipart upload.");
    const url = chunked
      ? undefined
      : await getSignedUrl(
          publicClient,
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            ContentType: input.mimeType,
            ContentLength: input.sizeBytes,
          }),
          { expiresIn: 600 },
        );
    try {
      await serializable(async (tx) => {
        if (directConversationId) {
          await requireDirectConversation(
            tx,
            directConversationId,
            auth.session.user.id,
          );
        } else {
          await deletionMembership(
            tx,
            auth.session.user.id,
            auth.membership.circleId,
          );
        }
        if (directConversationId)
          await reserveMessageUpload(tx, auth.session.user.id, input.sizeBytes);
        await tx.mediaUpload.create({
          data: {
            id,
            ownerId: auth.session.user.id,
            circleId: directConversationId ? null : auth.membership.circleId,
            directConversationId,
            ...input,
            ...(timelapse ? { timelapse } : null),
            objectKey: key,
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
      // Another request may have created this idempotent ticket while this
      // request was waiting. Its distinct staging key remains untouched.
      if (messageInput.success) {
        const existing = await existingTicket();
        if (existing) return ticketResponse(existing);
      }
      throw error;
    }
    return Response.json({
      id,
      url,
      partSize: chunked ? mediaPartBytes : undefined,
    });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = handlePOST;
