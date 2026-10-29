import { randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { sanitizeImage } from "@/lib/image";
import { authorizedMedia, ownedMediaScope } from "@/lib/media-access";
import { startMediaProcessing } from "@/lib/media-dispatch";
import {
  completeMediaUpload,
  mediaUploadProgress,
  signMediaPart,
} from "@/lib/media-multipart";
import { mediaVersion, playbackTicket } from "@/lib/media-playback";
import { uploadLifetimeMs } from "@/lib/media-policy";
import { safeFileName } from "@/lib/message-file-policy";
import { getPrisma } from "@/lib/prisma";
import { immutableImageResponse, putMedia, r2, videoResponse } from "@/lib/r2";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { readBoundedBody } from "@/lib/request-body";

export const runtime = "nodejs";
export const maxDuration = 120;
type Context = { params: Promise<{ id: string }> };
async function handlePOST(request: Request, context: Context) {
  if (!hasSameOrigin(request))
    return Response.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "media-finalize", 300, 600_000);
    const { id } = await context.params;
    const ticket = await getPrisma().mediaUpload.findFirst({
      where: {
        id,
        ...ownedMediaScope(auth.session.user.id, auth.membership.circleId),
      },
    });
    if (!ticket) throw new DomainError("Upload not found.", 404);
    if (ticket.ready) return Response.json({ id, ready: true });
    if (ticket.uploadedAt && ticket.mimeType.startsWith("video/")) {
      if (ticket.processingError && !ticket.pendingProofId)
        await getPrisma().mediaUpload.updateMany({
          where: { id, processingError: { not: null }, pendingProofId: null },
          data: {
            processingError: null,
            encodeAttempt: { increment: 1 },
            progress: 0,
          },
        });
      await startMediaProcessing(id);
      return Response.json({ id, ready: false }, { status: 202 });
    }
    if (Date.now() - ticket.createdAt.getTime() > uploadLifetimeMs)
      throw new DomainError("Upload expired. Choose the file again.");
    if (ticket.id.startsWith("f_")) {
      await completeMediaUpload(ticket);
      await getPrisma().mediaUpload.updateMany({
        where: { id, ready: false },
        data: { ready: true, uploadedAt: new Date(), uploadId: null },
      });
      return Response.json({ id, ready: true });
    }
    if (ticket.mimeType.startsWith("video/")) {
      await completeMediaUpload(ticket);
      await getPrisma().mediaUpload.updateMany({
        where: { id, uploadedAt: null },
        data: { uploadedAt: new Date() },
      });
      await startMediaProcessing(id);
      return Response.json({ id, ready: false }, { status: 202 });
    }
    if (ticket.uploadId) await completeMediaUpload(ticket);
    const { client, bucket } = r2();
    const object = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: ticket.objectKey }),
    );
    if (!object.Body || BigInt(object.ContentLength ?? -1) !== ticket.sizeBytes)
      throw new DomainError("Incomplete upload. Choose the file again.");
    const bytes = await readBoundedBody(
      new Request("http://media.local", {
        method: "POST",
        body: object.Body.transformToWebStream(),
        duplex: "half",
      } as RequestInit),
      Number(ticket.sizeBytes),
    );
    if (BigInt(bytes.length) !== ticket.sizeBytes)
      throw new DomainError("Incomplete upload.");
    let data = bytes;
    let mimeType = ticket.mimeType;
    if (mimeType.startsWith("image/")) {
      const image = await sanitizeImage(
        new File([bytes], "upload", { type: mimeType }),
      );
      data = image.data;
      mimeType = image.mimeType;
    }
    // Never serve the writable staging key. A fresh immutable key also makes concurrent finalization safe.
    const key = `media/${id}/${randomUUID()}`;
    await putMedia(key, data, mimeType);
    await getPrisma().mediaUpload.updateMany({
      where: { id, ready: false },
      data: {
        ready: true,
        objectKey: key,
        mimeType,
        sizeBytes: data.length,
        uploadId: null,
      },
    });
    await client.send(
      new DeleteObjectCommand({ Bucket: bucket, Key: ticket.objectKey }),
    );
    return Response.json({ id, ready: true });
  } catch (error) {
    return jsonError(error);
  }
}
async function handleGET(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const media = await authorizedMedia(request.headers, id);
    if (!media) return Response.json({ error: "Not found." }, { status: 404 });
    const protectPrivateMedia = (response: Response) => {
      // Never reuse a cached DM attachment after signing into another account.
      if (media.directConversationId)
        response.headers.set(
          "cache-control",
          "private, no-store, no-transform",
        );
      return response;
    };
    if (media.id.startsWith("f_")) {
      if (new URL(request.url).searchParams.get("metadata") === "1")
        return Response.json(
          {
            name: media.fileName ?? "attachment",
            size: Number(media.sizeBytes),
          },
          { headers: { "cache-control": "private, no-store" } },
        );
      const response = await videoResponse(
        media.objectKey,
        "application/octet-stream",
        request,
        false,
      );
      const name = safeFileName(media.fileName ?? "attachment");
      const encoded = encodeURIComponent(name).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16)}`,
      );
      response.headers.set(
        "content-disposition",
        `attachment; filename="attachment"; filename*=UTF-8''${encoded}`,
      );
      response.headers.set(
        "content-security-policy",
        "sandbox; default-src 'none'",
      );
      return response;
    }
    if (new URL(request.url).searchParams.get("playback") === "1") {
      return Response.json(await playbackTicket(media), {
        headers: { "cache-control": "private, no-store" },
      });
    }
    if (new URL(request.url).searchParams.get("poster") === "1") {
      if (!media.posterKey)
        return Response.json({ error: "No poster." }, { status: 404 });
      return protectPrivateMedia(
        await immutableImageResponse(media.posterKey, "image/webp"),
      );
    }
    if (media.mimeType.startsWith("image/"))
      return protectPrivateMedia(
        await immutableImageResponse(media.objectKey, media.mimeType),
      );
    return protectPrivateMedia(
      await videoResponse(
        media.objectKey,
        media.mimeType,
        request,
        new URL(request.url).searchParams.get("v") ===
          mediaVersion(media.objectKey),
      ),
    );
  } catch (error) {
    return jsonError(error);
  }
}

async function handlePATCH(request: Request, context: Context) {
  if (!hasSameOrigin(request))
    return Response.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const { id } = await context.params;
    const media = await getPrisma().mediaUpload.findFirst({
      where: {
        id,
        ...ownedMediaScope(auth.session.user.id, auth.membership.circleId),
      },
    });
    if (!media) throw new DomainError("Upload not found.", 404);
    await limitAction(auth.session.user.id, "media-parts", 6000, 600_000);
    const input = (await readJson(request)) as {
      part?: number;
      resume?: boolean;
    };
    if (input?.resume === true)
      return Response.json(await mediaUploadProgress(media), {
        headers: { "cache-control": "private, no-store" },
      });
    const url = await signMediaPart(media, Number(input?.part));
    return Response.json({ url });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = instrumentRoute("/api/media/[id]", handlePOST);
export const GET = instrumentRoute("/api/media/[id]", handleGET);
export const PATCH = instrumentRoute("/api/media/[id]", handlePATCH);
