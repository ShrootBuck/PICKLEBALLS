import { jsonError, readJson } from "@/lib/api";
import {
  queueMediaPost,
  startPendingMediaPost,
} from "@/lib/pending-media-post";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  if (!hasSameOrigin(request))
    return Response.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "video-posts", 30, 60_000);
    const pending = await queueMediaPost(
      auth.session.user.id,
      auth.membership.circleId,
      await readJson(request, 32_000),
    );
    if (!pending.publishedAt && !pending.error) {
      try {
        await startPendingMediaPost(pending.id, pending.attempt);
      } catch {
        // The worker sweep dispatches committed posts missed during a restart.
        console.warn("Pending media post dispatch will be retried", {
          pendingId: pending.id,
        });
      }
    }
    return Response.json({ pending: { id: pending.id } }, { status: 202 });
  } catch (error) {
    return jsonError(error);
  }
}
