import { NextResponse } from "next/server";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import { proposeBucketItem } from "@/lib/bucket-list";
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
    await limitAction(auth.session.user.id, "bucket-ideas", 20, 60_000);
    const item = await proposeBucketItem(
      auth.session.user.id,
      auth.membership.circleId,
      await readJson(request),
    );
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = instrumentRoute("/api/bucket-list", handlePOST);
