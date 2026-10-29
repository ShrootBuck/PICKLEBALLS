import { NextResponse } from "next/server";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import {
  getPostLikes,
  postLikeSchema,
  postLikesQuerySchema,
  setPostLike,
} from "@/lib/post-likes";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

async function handlePUT(request: Request) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "likes", 120, 60_000);
    const parsed = postLikeSchema.safeParse(await readJson(request));
    if (!parsed.success)
      return NextResponse.json({ error: "Invalid like." }, { status: 400 });
    return NextResponse.json(
      await setPostLike(
        auth.session.user.id,
        auth.membership.circleId,
        parsed.data,
      ),
    );
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGET(request: Request) {
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const parsed = postLikesQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!parsed.success)
      return NextResponse.json(
        { error: "Invalid like target." },
        { status: 400 },
      );
    return NextResponse.json(
      await getPostLikes(
        auth.session.user.id,
        auth.membership.circleId,
        parsed.data,
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}

export const PUT = instrumentRoute("/api/likes", handlePUT);
export const GET = instrumentRoute("/api/likes", handleGET);
