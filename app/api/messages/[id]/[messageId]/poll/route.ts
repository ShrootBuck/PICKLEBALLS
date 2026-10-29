import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import {
  directMessageUser,
  privateMessageResponse,
} from "@/lib/direct-message-request";
import { closePoll, voteOnPoll } from "@/lib/direct-messages";
import { limitAction } from "@/lib/rate-limit";

type Context = { params: Promise<{ id: string; messageId: string }> };
async function handlePUT(request: Request, context: Context) {
  try {
    const userId = await directMessageUser(request);
    await limitAction(userId, "dm-poll", 120, 60_000);
    const { id, messageId } = await context.params;
    return privateMessageResponse(
      {
        message: await voteOnPoll(
          userId,
          id,
          messageId,
          await readJson(request),
        ),
      },
      200,
      request,
    );
  } catch (error) {
    return jsonError(error);
  }
}
async function handlePATCH(request: Request, context: Context) {
  try {
    const userId = await directMessageUser(request);
    await limitAction(userId, "dm-poll", 120, 60_000);
    const { id, messageId } = await context.params;
    return privateMessageResponse(
      {
        message: await closePoll(userId, id, messageId),
      },
      200,
      request,
    );
  } catch (error) {
    return jsonError(error);
  }
}

export const PUT = instrumentRoute(
  "/api/messages/[id]/[messageId]/poll",
  handlePUT,
);
export const PATCH = instrumentRoute(
  "/api/messages/[id]/[messageId]/poll",
  handlePATCH,
);
