import { NextResponse } from "next/server";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import { voteOnBucketItem } from "@/lib/bucket-list";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

export const runtime = "nodejs";

async function handlePUT(
  request: Request,
  context: RouteContext<"/api/bucket-list/[id]/vote">,
) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "bucket-votes", 60, 60_000);
    const { id } = await context.params;
    const item = await voteOnBucketItem(
      id,
      auth.session.user.id,
      auth.membership.circleId,
      await readJson(request),
    );
    return NextResponse.json({ item });
  } catch (error) {
    return jsonError(error);
  }
}

export const PUT = instrumentRoute("/api/bucket-list/[id]/vote", handlePUT);
