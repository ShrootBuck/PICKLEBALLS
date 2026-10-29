import { instrumentRoute } from "@/lib/analytics/route";
import { DomainError } from "@/lib/errors";
import { limitAction } from "@/lib/rate-limit";
import { readBoundedBody } from "@/lib/request-body";
import { saveSupportScreenshot } from "@/lib/support-files";
import { supportActor, supportResponse } from "@/lib/support-request";
import { supportFileBytes } from "@/lib/support-types";

const handlePOST = (request: Request) =>
  supportResponse(async () => {
    const actor = await supportActor(request);
    await limitAction(actor.userId, "support-screenshots", 20, 600_000);
    const bytes = await readBoundedBody(request, supportFileBytes);
    let name: string;
    try {
      name = decodeURIComponent(
        request.headers.get("x-file-name") || "Screenshot",
      );
    } catch {
      throw new DomainError("Invalid screenshot name.");
    }
    return saveSupportScreenshot(
      actor.userId,
      new File([bytes], name, {
        type: request.headers.get("content-type") || "application/octet-stream",
      }),
    );
  }, 201);

export const POST = instrumentRoute("/api/support/attachments", handlePOST);
