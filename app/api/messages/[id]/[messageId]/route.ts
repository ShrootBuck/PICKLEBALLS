import { jsonError, readJson } from "@/lib/api";
import {
  directMessageUser,
  privateMessageResponse,
} from "@/lib/direct-message-request";
import {
  deleteDirectMessage,
  reactToDirectMessage,
} from "@/lib/direct-messages";
import { limitAction } from "@/lib/rate-limit";

type Context = { params: Promise<{ id: string; messageId: string }> };
async function handlePUT(request: Request, context: Context) {
  try {
    const userId = await directMessageUser(request);
    await limitAction(userId, "dm-react", 120, 60_000);
    const { id, messageId } = await context.params;
    return privateMessageResponse(
      {
        message: await reactToDirectMessage(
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
async function handleDELETE(request: Request, context: Context) {
  try {
    const userId = await directMessageUser(request);
    await limitAction(userId, "dm-delete", 60, 60_000);
    const { id, messageId } = await context.params;
    return privateMessageResponse(
      {
        message: await deleteDirectMessage(userId, id, messageId),
      },
      200,
      request,
    );
  } catch (error) {
    return jsonError(error);
  }
}

export const PUT = handlePUT;
export const DELETE = handleDELETE;
