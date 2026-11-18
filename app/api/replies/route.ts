import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/api";
import { likeInclude, likeSummary } from "@/lib/like-summary";
import { assertInteractionVisible, visibility } from "@/lib/moderation";
import { getPrisma } from "@/lib/prisma";
import { getProofDiscussion } from "@/lib/proof-discussion";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { createSocialReply } from "@/lib/social-replies";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  }
  const auth = await getRequestMembership(request.headers);
  if (!auth) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  try {
    await limitAction(auth.session.user.id, "replies", 60, 60_000);
    const reply = await createSocialReply(
      auth.session.user.id,
      auth.membership.circleId,
      await readJson(request),
    );
    return NextResponse.json({ reply }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGET(request: Request) {
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const query = z
    .object({
      targetType: z.enum([
        "COMMITMENT",
        "CHECK_IN",
        "CHECK_IN_UPDATE",
        "PROOF",
        "REVIEW",
        "BUCKET_ITEM",
        "STREAK_EVENT",
        "SCREEN_TIME",
      ]),
      targetId: z.string().min(1).max(100),
      before: z.string().min(1).max(100).optional(),
    })
    .safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success)
    return NextResponse.json(
      { error: "Invalid reply query." },
      { status: 400 },
    );
  try {
    const { targetType, targetId, before } = query.data;
    if (targetType === "PROOF") {
      return NextResponse.json(
        await getProofDiscussion(
          auth.membership.circleId,
          targetId,
          before,
          auth.session.user.id,
        ),
      );
    }
    await assertInteractionVisible(
      auth.session.user.id,
      auth.membership.circleId,
      targetType,
      targetId,
    );
    const hidden = await visibility(
      auth.session.user.id,
      auth.membership.circleId,
    );
    const field = {
      COMMITMENT: "commitmentId",
      CHECK_IN: "checkInId",
      CHECK_IN_UPDATE: "checkInUpdateId",
      PROOF: "proofId",
      REVIEW: "reviewId",
      BUCKET_ITEM: "bucketItemId",
      STREAK_EVENT: "streakEventId",
      SCREEN_TIME: "screenTimeSubmissionId",
    }[targetType];
    const where = {
      authorId: { notIn: hidden.users },
      id: { notIn: hidden.ids("reply") },
      circleId: auth.membership.circleId,
      [field]: targetId,
    };
    const cursor = before
      ? await getPrisma().socialReply.findFirst({
          where: { ...where, id: before },
          select: { createdAt: true, id: true },
        })
      : null;
    if (before && !cursor)
      return NextResponse.json({ error: "Reply not found." }, { status: 404 });
    const rows = await getPrisma().socialReply.findMany({
      where: {
        ...where,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 51,
      include: {
        ...likeInclude(auth.session.user.id),
        author: {
          select: { id: true, name: true, image: true, initials: true },
        },
      },
    });
    return NextResponse.json({
      replies: rows
        .slice(0, 50)
        .map((row) => ({ ...row, ...likeSummary(row) })),
      hasMore: rows.length > 50,
    });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = handlePOST;
export const GET = handleGET;
