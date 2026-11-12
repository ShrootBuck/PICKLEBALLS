import { jsonError, readJson } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { authorizedMedia, ownedMediaScope } from "@/lib/media-access";
import { finalizeImage, startMediaProcessing } from "@/lib/media-dispatch";
import {
  completeMediaUpload,
  mediaUploadProgress,
  signMediaPart,
} from "@/lib/media-multipart";
import { mediaVersion, playbackTicket } from "@/lib/media-playback";
import { uploadLifetimeMs } from "@/lib/media-policy";
import {
  mediaVariants,
  photoVariantFor,
  shortSide,
} from "@/lib/media-variants";
import { safeFileName } from "@/lib/message-file-policy";
import { getPrisma } from "@/lib/prisma";
import { immutableImageResponse, videoResponse } from "@/lib/r2";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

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
    if (!ticket.mimeType.startsWith("image/"))
      throw new DomainError("Choose a supported attachment.");
    if (ticket.uploadId) await completeMediaUpload(ticket);
    await finalizeImage(id);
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
    const query = new URL(request.url).searchParams;
    const variants = mediaVariants(media.variants);
    if (media.mimeType.startsWith("image/")) {
      // ?w= asks for the smallest copy at least that wide. Until the copies
      // exist the full photo answers, cached briefly so the URL can improve.
      const width = Number(query.get("w"));
      const copy = width > 0 ? photoVariantFor(variants, width) : undefined;
      return protectPrivateMedia(
        await immutableImageResponse(
          copy?.key ?? media.objectKey,
          media.mimeType,
          !(width > 0) || Boolean(media.variantsAt),
        ),
      );
    }
    // ?r= names a smaller rendition by its short side, as listed in the ticket.
    const rendition = Number(query.get("r"));
    const key =
      (rendition > 0 &&
        variants.find((item) => shortSide(item) === rendition)?.key) ||
      media.objectKey;
    return protectPrivateMedia(
      await videoResponse(
        key,
        media.mimeType,
        request,
        query.get("v") === mediaVersion(key),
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

export const POST = handlePOST;
export const GET = handleGET;
export const PATCH = handlePATCH;
