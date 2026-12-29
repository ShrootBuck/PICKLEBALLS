import { readJson } from "@/lib/api";
import { auth } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { limitAction } from "@/lib/rate-limit";
import { hasSameOrigin } from "@/lib/request-origin";
import { sleepResponse } from "@/lib/sleep-http";
import { setSleepSharing, sleepBoard } from "@/lib/sleep-server";

async function session(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) throw new DomainError("Sign in first.", 401);
  return session;
}
export function GET(request: Request) {
  return sleepResponse(async () => {
    const { user } = await session(request);
    const query = new URL(request.url).searchParams;
    return sleepBoard(
      user.id,
      request.headers.get("x-pb-circle") ?? query.get("circle"),
      query.get("day"),
      query.get("member"),
    );
  });
}
export function POST(request: Request) {
  return sleepResponse(async () => {
    if (!hasSameOrigin(request)) throw new DomainError("Bad origin.", 403);
    const current = await session(request);
    await limitAction(current.user.id, "sleep-preference", 30);
    return setSleepSharing(
      current.user.id,
      current.session.id,
      await readJson(request, 2048),
    );
  });
}
