import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import {
  directMessageUser,
  privateMessageResponse,
} from "@/lib/direct-message-request";
import { publishTyping } from "@/lib/message-typing";

async function handlePOST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await directMessageUser(request);
    await publishTyping(
      userId,
      (await context.params).id,
      await readJson(request),
    );
    return privateMessageResponse({ ok: true }, 200, request);
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = instrumentRoute("/api/messages/[id]/typing", handlePOST);
