import { NextResponse } from "next/server";
import { z } from "zod";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import { createGroupInvite, groupInviteView } from "@/lib/group-invites";
import { getPrisma } from "@/lib/prisma";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

async function handleGET(request: Request) {
  const auth = await getRequestMembership(request.headers);
  if (auth?.membership.role !== "OWNER")
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    const links = await getPrisma().circleInviteLink.findMany({
      where: {
        circleId: auth.membership.circleId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json(
      await Promise.all(
        links.map((link) =>
          groupInviteView(
            link,
            process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin,
            auth.membership.circle.timeZone,
          ),
        ),
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}

async function handlePOST(request: Request) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (auth?.membership.role !== "OWNER")
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = z
    .object({
      days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
      circleId: z.string().min(1).max(100),
    })
    .safeParse(await readJson(request).catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { error: "Choose 1, 7, or 30 days." },
      { status: 400 },
    );
  if (parsed.data.circleId !== auth.membership.circleId)
    return NextResponse.json(
      {
        error: "Your active circle changed. Refresh owner tools and try again.",
      },
      { status: 409 },
    );
  try {
    await limitAction(auth.session.user.id, "invite-links", 20, 3_600_000);
    const link = await createGroupInvite(
      auth.membership.circleId,
      parsed.data.days,
    );
    return NextResponse.json(
      await groupInviteView(
        link,
        process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin,
        auth.membership.circle.timeZone,
      ),
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}

async function handleDELETE(request: Request) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (auth?.membership.role !== "OWNER")
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = z
    .object({
      id: z.string().min(1).max(100),
      circleId: z.string().min(1).max(100),
    })
    .safeParse(await readJson(request).catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { error: "Choose a link to revoke." },
      { status: 400 },
    );
  if (parsed.data.circleId !== auth.membership.circleId)
    return NextResponse.json(
      {
        error: "Your active circle changed. Refresh owner tools and try again.",
      },
      { status: 409 },
    );
  try {
    const result = await getPrisma().circleInviteLink.updateMany({
      where: {
        id: parsed.data.id,
        circleId: auth.membership.circleId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    if (!result.count)
      return NextResponse.json(
        { error: "This link was already revoked or is unavailable." },
        { status: 404 },
      );
    return NextResponse.json({ revoked: true });
  } catch (error) {
    return jsonError(error);
  }
}

export const GET = instrumentRoute("/api/admin/invite-links", handleGET);
export const POST = instrumentRoute("/api/admin/invite-links", handlePOST);
export const DELETE = instrumentRoute("/api/admin/invite-links", handleDELETE);
