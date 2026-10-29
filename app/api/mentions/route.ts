import { z } from "zod";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError } from "@/lib/api";
import { directMessageUser } from "@/lib/direct-message-request";
import { DomainError } from "@/lib/errors";
import { mentionCandidates } from "@/lib/mention-access";
import { getRequestMembership } from "@/lib/request";

async function handleGET(request: Request) {
  try {
    const userId = await directMessageUser(request);
    const scope = z
      .object({
        conversationId: z.string().min(1).max(100).optional(),
        circleId: z.string().min(1).max(100).optional(),
      })
      .safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!scope.success) throw new DomainError("Invalid mention scope.");
    if (!scope.data.conversationId && !scope.data.circleId) {
      const auth = await getRequestMembership(request.headers);
      if (!auth) throw new DomainError("Circle not found.", 404);
      scope.data.circleId = auth.membership.circleId;
    }
    return Response.json(
      { people: await mentionCandidates(userId, scope.data) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}

export const GET = instrumentRoute("/api/mentions", handleGET);
