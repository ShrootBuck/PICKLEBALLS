import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import {
  directMessageUser,
  privateMessageResponse,
} from "@/lib/direct-message-request";
import { sendPollMessage } from "@/lib/direct-messages";
import { limitAction } from "@/lib/rate-limit";

// A distinct endpoint makes an older server reject a poll safely during rollout,
// rather than stripping its payload and accepting it as an ordinary message.
async function handlePOST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await directMessageUser(request);
    await limitAction(userId, "dm-send", 60, 60_000);
    return privateMessageResponse(
      {
        message: await sendPollMessage(
          userId,
          (await context.params).id,
          await readJson(request),
        ),
      },
      201,
      request,
    );
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = instrumentRoute("/api/messages/[id]/polls", handlePOST);
