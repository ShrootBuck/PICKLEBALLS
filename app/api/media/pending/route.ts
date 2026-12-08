import { jsonError, readJson } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { startPendingProof } from "@/lib/media-dispatch";
import {
  pendingMediaPostStatus,
  updatePendingMediaPost,
} from "@/lib/pending-media-post";
import { pendingProofStatus } from "@/lib/pending-proof";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { serializable } from "@/lib/transaction";

async function handleGET(request: Request) {
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  const ownerId = auth.session.user.id;
  const circleId = auth.membership.circleId;
  const includePosts = new URL(request.url).searchParams.get("posts") === "1";
  const [pending, posts] = await Promise.all([
    pendingProofStatus(ownerId, circleId),
    includePosts ? pendingMediaPostStatus(ownerId, circleId) : undefined,
  ]);
  return Response.json(
    { pending, posts },
    { headers: { "cache-control": "private, no-store" } },
  );
}
async function handlePOST(request: Request) {
  if (!hasSameOrigin(request))
    return Response.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const input = (await readJson(request)) as {
      id?: string;
      action?: string;
      post?: boolean;
    };
    if (
      typeof input?.id !== "string" ||
      (input.action !== "retry" && input.action !== "dismiss")
    )
      throw new DomainError("Invalid action.");
    const id = input.id;
    if (input.post === true) {
      await updatePendingMediaPost(
        id,
        auth.session.user.id,
        auth.membership.circleId,
        input.action,
      );
      return Response.json({ ok: true });
    }
    const pending = await serializable(async (tx) => {
      const pending = await tx.pendingProof.findFirst({
        where: {
          id,
          ownerId: auth.session.user.id,
          circleId: auth.membership.circleId,
          dismissed: false,
        },
      });
      if (!pending) throw new DomainError("Post not found.", 404);
      if (input.action === "dismiss") {
        if (!pending.proofId && !pending.error)
          throw new DomainError(
            "Wait for processing to finish before removing this submission.",
            409,
          );
        await tx.pendingProof.update({
          where: { id },
          data: { dismissed: true },
        });
        await tx.mediaUpload.updateMany({
          where: { pendingProofId: id, claimed: false },
          data: { pendingProofId: null },
        });
      } else {
        if (pending.proofId || !pending.error)
          throw new DomainError(
            "This post is already published or still processing.",
            409,
          );
        await tx.pendingProof.update({
          where: { id },
          data: { error: null, attempt: { increment: 1 } },
        });
        await tx.mediaUpload.updateMany({
          where: {
            pendingProofId: id,
            ready: false,
            processingError: { not: null },
          },
          data: {
            processingError: null,
            encodeAttempt: { increment: 1 },
            progress: 0,
          },
        });
      }
      return pending;
    });
    if (input.action === "retry") await startPendingProof(pending.id);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

export const GET = handleGET;
export const POST = handlePOST;
