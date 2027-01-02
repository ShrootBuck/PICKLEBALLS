import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/api";
import { startPendingProof } from "@/lib/media-dispatch";
import { mediaIdsSchema } from "@/lib/media-policy";
import { queueProof } from "@/lib/pending-proof";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { submitProof } from "@/lib/tasks";

export const runtime = "nodejs";
export const maxDuration = 120;

async function handlePOST(
  request: Request,
  context: RouteContext<"/api/commitments/[id]/proof">,
) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "uploads", 30, 600_000);
    const { id } = await context.params;
    const parsed = z
      .object({
        mediaIds: mediaIdsSchema,
        note: z.string().trim().max(500).nullish(),
      })
      .safeParse(await readJson(request));
    if (!parsed.success || !parsed.data.mediaIds.length)
      return NextResponse.json(
        {
          error:
            "Attach a photo or video and keep the note within 500 characters.",
        },
        { status: 400 },
      );
    const { mediaIds, note } = parsed.data;
    if (mediaIds.some((mediaId) => mediaId.startsWith("v_"))) {
      const pending = await queueProof(
        id,
        auth.session.user.id,
        auth.membership.circleId,
        mediaIds,
        note || null,
      );
      try {
        await startPendingProof(pending.id);
      } catch {
        console.warn("Pending proof dispatch will be retried", {
          pendingId: pending.id,
        });
      }
      return Response.json(
        { pending: { id: pending.id, proofId: pending.proofId } },
        { status: 202 },
      );
    }
    const proof = await submitProof(
      id,
      auth.session.user.id,
      auth.membership.circleId,
      mediaIds,
      note || null,
    );

    return NextResponse.json({ proof }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = handlePOST;
