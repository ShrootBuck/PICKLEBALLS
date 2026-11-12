import { NextResponse } from "next/server";

import { jsonError, readJson } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { limitAction } from "@/lib/rate-limit";
import {
  deleteRecurringTask,
  updateRecurringTask,
} from "@/lib/recurring-tasks";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

export const runtime = "nodejs";

type Context = RouteContext<"/api/commitments/recurring/[id]">;

// The active circle can change in another tab. Never apply a change to a
// repeat the person is no longer looking at.
async function authorize(request: Request) {
  if (!hasSameOrigin(request))
    return {
      response: NextResponse.json({ error: "Bad origin." }, { status: 403 }),
    };
  const auth = await getRequestMembership(request.headers);
  if (!auth)
    return {
      response: NextResponse.json({ error: "Sign in first." }, { status: 401 }),
    };
  return { auth };
}

function requireCircle(body: unknown, circleId: string) {
  if ((body as { circleId?: unknown } | null)?.circleId !== circleId)
    throw new DomainError(
      "Your active circle changed. Refresh and try again.",
      409,
    );
}

async function handlePATCH(request: Request, context: Context) {
  const { auth, response } = await authorize(request);
  if (!auth) return response;
  try {
    const { id } = await context.params;
    const body = await readJson(request);
    requireCircle(body, auth.membership.circleId);
    await limitAction(auth.session.user.id, "tasks", 30, 60_000);
    const repeat = await updateRecurringTask(
      id,
      auth.session.user.id,
      auth.membership.circleId,
      body,
    );
    return NextResponse.json({ repeat });
  } catch (error) {
    return jsonError(error);
  }
}

async function handleDELETE(request: Request, context: Context) {
  const { auth, response } = await authorize(request);
  if (!auth) return response;
  try {
    const { id } = await context.params;
    requireCircle(await readJson(request), auth.membership.circleId);
    await deleteRecurringTask(
      id,
      auth.session.user.id,
      auth.membership.circleId,
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

export const PATCH = handlePATCH;
export const DELETE = handleDELETE;
