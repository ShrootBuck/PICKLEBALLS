import { setAnalyticsActor } from "@/lib/analytics/context";
import "server-only";

import { z } from "zod";
import { jsonError, readJson } from "@/lib/api";
import { auth } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { limitAction } from "@/lib/rate-limit";
import { hasSameOrigin } from "@/lib/request";
import { isSuperAdmin } from "@/lib/super-admin";
import {
  changeSupportThread,
  createSupportThread,
  replyToSupport,
  type SupportActor,
  supportList,
  supportThread,
} from "@/lib/support";
import { dispatchSupportPushes } from "@/lib/support-push";
import { supportMessageSchema } from "@/lib/support-types";

export async function supportActor(
  request: Request,
  admin = false,
): Promise<SupportActor> {
  if (request.method !== "GET" && !hasSameOrigin(request))
    throw new DomainError("Bad origin.", 403);
  const session = await auth.api.getSession({ headers: request.headers });
  setAnalyticsActor(session?.user);
  if (!session) throw new DomainError("Sign in first.", 401);
  if (admin && !(await isSuperAdmin(session.user.id)))
    throw new DomainError("Not found.", 404);
  return { userId: session.user.id, admin };
}
export async function supportResponse(
  work: () => Promise<unknown>,
  status = 200,
) {
  let response: Response;
  try {
    response = Response.json(await work(), { status });
  } catch (error) {
    response = jsonError(error);
  }
  response.headers.set("cache-control", "private, no-store");
  return response;
}
async function dispatch() {
  try {
    await dispatchSupportPushes();
  } catch {
    console.warn("Support notification dispatch deferred to recovery");
  }
}
export function supportInboxRoute(request: Request, admin = false) {
  return supportResponse(
    async () => {
      const actor = await supportActor(request, admin);
      if (request.method === "GET") {
        return supportList(
          actor,
          Object.fromEntries(new URL(request.url).searchParams),
        );
      }
      await limitAction(
        actor.userId,
        admin ? "support-bulk" : "support-create",
        admin ? 15 : 10,
        3600_000,
      );
      const raw = await readJson(request, 40_000);
      if (admin) {
        const input = z
          .object({
            ids: z.array(z.string().min(1).max(100)).min(1).max(25),
            message: supportMessageSchema,
          })
          .safeParse(raw);
        if (
          !input.success ||
          input.data.message.internal ||
          input.data.message.attachmentIds.length
        )
          throw new DomainError(
            "Choose up to 25 conversations and write a reply.",
          );
        // Stable per-thread keys make retry safe even if the connection drops midway.
        for (const id of new Set(input.data.ids))
          await replyToSupport(actor, id, input.data.message);
        await dispatch();
        return { ok: true };
      }
      const result = await createSupportThread(actor, raw);
      await dispatch();
      return result;
    },
    request.method === "POST" ? 201 : 200,
  );
}
export function supportThreadRoute(
  request: Request,
  params: Promise<{ id: string }>,
  admin = false,
) {
  return supportResponse(async () => {
    const actor = await supportActor(request, admin);
    const { id } = await params;
    if (request.method === "GET") {
      const raw = new URL(request.url).searchParams.get("before");
      const cursor = z.coerce
        .number()
        .int()
        .min(1)
        .max(2147483647)
        .safeParse(raw);
      if (raw !== null && !cursor.success)
        throw new DomainError("Invalid message cursor.");
      return supportThread(
        actor,
        id,
        raw !== null && cursor.success ? cursor.data : undefined,
      );
    }
    await limitAction(actor.userId, "support-reply", 90, 60_000);
    const raw = await readJson(request, 40_000);
    const result =
      request.method === "POST"
        ? await replyToSupport(actor, id, raw)
        : await changeSupportThread(actor, id, raw);
    if (
      request.method === "POST" ||
      (raw as { action?: string })?.action === "status"
    )
      await dispatch();
    return result;
  });
}
