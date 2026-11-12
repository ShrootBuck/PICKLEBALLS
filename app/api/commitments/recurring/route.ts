import { NextResponse } from "next/server";

import { jsonError, readJson } from "@/lib/api";
import { limitAction } from "@/lib/rate-limit";
import { createRecurringTask } from "@/lib/recurring-tasks";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  if (!hasSameOrigin(request))
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await limitAction(auth.session.user.id, "tasks", 30, 60_000);
    const result = await createRecurringTask(
      auth.session.user.id,
      auth.membership.circleId,
      await readJson(request),
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = handlePOST;
