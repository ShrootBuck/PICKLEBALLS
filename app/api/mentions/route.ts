import { z } from "zod";

import { jsonError } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { mentionCandidates } from "@/lib/mention-access";
import { getRequestMembership } from "@/lib/request";

async function handleGET(request: Request) {
  try {
    const auth = await getRequestMembership(request.headers);
    if (!auth) throw new DomainError("Sign in first.", 401);
    const scope = z
      .strictObject({
        circleId: z.string().min(1).max(100).default(auth.membership.circleId),
      })
      .safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!scope.success) throw new DomainError("Invalid mention scope.");
    return Response.json(
      {
        people: await mentionCandidates(auth.session.user.id, scope.data),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}

export const GET = handleGET;
