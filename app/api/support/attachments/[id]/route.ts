import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { immutableImageResponse } from "@/lib/r2";
import { authorizedSupportScreenshot } from "@/lib/support-files";
import { supportActor } from "@/lib/support-request";

async function handleGET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  let response: Response;
  try {
    const actor = await supportActor(request);
    const file = await authorizedSupportScreenshot(
      actor.userId,
      (await context.params).id,
    );
    if (!file) throw new DomainError("Not found.", 404);
    response = await immutableImageResponse(file.objectKey, "image/webp");
  } catch (error) {
    response = jsonError(error);
  }
  response.headers.set("cache-control", "private, no-store, no-transform");
  response.headers.set("x-content-type-options", "nosniff");
  return response;
}

export const GET = instrumentRoute("/api/support/attachments/[id]", handleGET);
