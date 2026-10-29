import { NextResponse } from "next/server";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import { approvePost } from "@/lib/post-approvals";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "reviews", 30, 60_000);
    return NextResponse.json(
      await approvePost(
        auth.session.user.id,
        auth.membership.circleId,
        await readJson(request),
      ),
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = instrumentRoute("/api/post-approvals", handlePOST);
