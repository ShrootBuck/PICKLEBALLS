import { jsonError } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { getPrisma } from "@/lib/prisma";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { readBoundedBody } from "@/lib/request-body";
import { readSleep, sleepBoard } from "@/lib/sleep-server";
import { dateKey, parseDateKey } from "@/lib/time";

export const runtime = "nodejs";
export const maxDuration = 120;

async function handle(request: Request) {
  try {
    if (request.method !== "GET" && !hasSameOrigin(request))
      throw new DomainError("Bad origin.", 403);
    const auth = await getRequestMembership(request.headers);
    if (!auth) throw new DomainError("Sign in first.", 401);
    const { userId, circleId, circle } = auth.membership;
    const params = new URL(request.url).searchParams;
    const day = params.get("day");
    if (request.method === "GET") {
      return Response.json(
        await sleepBoard(userId, circleId, circle.timeZone, day),
        {
          headers: { "Cache-Control": "private, no-store" },
        },
      );
    }
    if (params.get("circleId") !== circleId)
      throw new DomainError(
        "Your circle changed. Reload before continuing.",
        409,
      );
    const wakeDate = day && parseDateKey(day);
    if (!wakeDate) throw new DomainError("Choose a wake-up date.");
    if (request.method === "DELETE") {
      await limitAction(userId, "sleep-delete", 30, 600_000);
      await getPrisma().sleepEntry.deleteMany({
        where: { userId, circleId, wakeDate },
      });
      return Response.json({ removed: true });
    }
    if (day !== dateKey(circle.timeZone))
      throw new DomainError("The date changed. Reload to log last night.", 409);
    if (request.headers.get("x-sleep-consent") !== "yes")
      throw new DomainError(
        "Allow the AI reader to process this screenshot first.",
      );
    await limitAction(userId, "sleep-read", 20, 3_600_000);
    const bytes = await readBoundedBody(request, 10 * 1024 * 1024);
    const file = new File([bytes], "sleep", {
      type: request.headers.get("content-type") ?? "",
    });
    return Response.json(await readSleep(userId, circleId, day, file));
  } catch (error) {
    return jsonError(error);
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
