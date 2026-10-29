import { NextResponse } from "next/server";
import { z } from "zod";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import { inboxKinds } from "@/lib/notification-policy";
import { getPrisma } from "@/lib/prisma";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

export const runtime = "nodejs";

async function handlePATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  }
  const auth = await getRequestMembership(request.headers);
  if (!auth) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  try {
    const { id } = await params;
    const body = z
      .object({ read: z.boolean() })
      .safeParse(await readJson(request));
    if (!body.success)
      return NextResponse.json(
        { error: "Choose a read state." },
        { status: 400 },
      );
    const read = body.data.read;
    const existing = await getPrisma().notification.findFirst({
      where: {
        id,
        recipientId: auth.session.user.id,
        circleId: auth.membership.circleId,
        kind: { in: inboxKinds },
      },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Notification not found." },
        { status: 404 },
      );
    }
    const updated = await getPrisma().notification.update({
      where: { id: existing.id },
      data: { readAt: read ? new Date() : null },
      select: { id: true, readAt: true },
    });
    return NextResponse.json({
      notification: {
        id: updated.id,
        readAt: updated.readAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}

export const PATCH = instrumentRoute("/api/notifications/[id]", handlePATCH);
