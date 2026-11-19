import { NextResponse } from "next/server";

import { jsonError } from "@/lib/api";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { completeSoloTask } from "@/lib/tasks";

export const runtime = "nodejs";

// Solo circles only: marks a task done without a proof photo.
async function handlePOST(
  request: Request,
  context: RouteContext<"/api/commitments/[id]/complete">,
) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "task-complete", 60, 600_000);
    const { id } = await context.params;
    const task = await completeSoloTask(
      id,
      auth.session.user.id,
      auth.membership.circleId,
    );
    return NextResponse.json({ task });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = handlePOST;
