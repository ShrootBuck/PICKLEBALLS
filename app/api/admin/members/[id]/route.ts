import { NextResponse } from "next/server";
import { z } from "zod";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import { removeCircleMember } from "@/lib/circles";
import { getInitials } from "@/lib/names";
import { getPrisma } from "@/lib/prisma";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

export const runtime = "nodejs";

const memberNameSchema = z.object({
  circleId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
});

async function handlePATCH(
  request: Request,
  context: RouteContext<"/api/admin/members/[id]">,
) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  }
  const auth = await getRequestMembership(request.headers);
  if (!auth || auth.membership.role !== "OWNER") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  try {
    const parsed = memberNameSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a name between 1 and 80 characters." },
        { status: 400 },
      );
    }
    if (parsed.data.circleId !== auth.membership.circleId) {
      return NextResponse.json(
        { error: "Your active circle changed. Refresh and try again." },
        { status: 409 },
      );
    }
    const { id } = await context.params;
    const updated = await getPrisma().user.updateMany({
      where: {
        id,
        memberships: { some: { circleId: auth.membership.circleId } },
      },
      data: { name: parsed.data.name, initials: getInitials(parsed.data.name) },
    });
    if (!updated.count) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 });
    }
    return NextResponse.json({ name: parsed.data.name });
  } catch (error) {
    return jsonError(error);
  }
}

async function handleDELETE(
  request: Request,
  context: RouteContext<"/api/admin/members/[id]">,
) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  }
  const auth = await getRequestMembership(request.headers);
  if (!auth || auth.membership.role !== "OWNER") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const body = await request.json().catch(() => null);
  if (body?.circleId !== auth.membership.circleId) {
    return NextResponse.json(
      { error: "Your active circle changed. Refresh and try again." },
      { status: 409 },
    );
  }
  const { id } = await context.params;
  try {
    const deleted = await removeCircleMember(
      id,
      auth.membership.circleId,
      auth.session.user.id,
    );
    if (!deleted.count) {
      return NextResponse.json(
        {
          error:
            "Member not found. Transfer ownership before removing an owner.",
        },
        { status: 404 },
      );
    }
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return jsonError(error);
  }
}

export const PATCH = instrumentRoute("/api/admin/members/[id]", handlePATCH);
export const DELETE = instrumentRoute("/api/admin/members/[id]", handleDELETE);
