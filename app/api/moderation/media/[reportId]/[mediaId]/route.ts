import { jsonError } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { legacyProofAttachment, moderationTarget } from "@/lib/moderation";
import type { ModerationKind } from "@/lib/moderation-types";
import { getPrisma } from "@/lib/prisma";
import { immutableImageResponse, videoResponse } from "@/lib/r2";
import { getRequestMembership } from "@/lib/request";
import { isSuperAdmin } from "@/lib/super-admin-policy";

export async function GET(
  request: Request,
  ctx: { params: Promise<{ reportId: string; mediaId: string }> },
) {
  try {
    const auth = await getRequestMembership(request.headers);
    const missing = new DomainError("Not found.", 404);
    if (!auth) throw missing;
    const { reportId, mediaId } = await ctx.params;
    const global = await isSuperAdmin(auth.session.user.id);
    if (!global && auth.membership.role !== "OWNER") throw missing;
    const db = getPrisma();
    const report = await db.contentReport.findFirst({
      where: {
        id: reportId,
        status: "PENDING",
        ...(!global
          ? {
              circleId: auth.membership.circleId,
              authorId: { not: auth.session.user.id },
            }
          : {}),
      },
    });
    if (!report) throw missing;
    const target = await moderationTarget(
      report.circleId,
      report.targetKind as ModerationKind,
      report.targetId,
    );
    if (!target?.mediaIds.includes(mediaId)) throw missing;
    if (report.targetKind === "proof" && mediaId === legacyProofAttachment) {
      const image = await db.taskProofImage.findUnique({
        where: { proofId: report.targetId },
      });
      if (!image) throw missing;
      if (image.objectKey) {
        const res = await immutableImageResponse(
          image.objectKey,
          image.mimeType,
        );
        res.headers.set("cache-control", "private, no-store");
        return res;
      }
      if (!image.data) throw missing;
      return new Response(image.data, {
        headers: {
          "content-type": image.mimeType,
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }
    const media = await db.mediaUpload.findFirst({
      where: {
        id: mediaId,
        circleId: report.circleId,
        directConversationId: null,
        ready: true,
      },
    });
    if (!media) throw missing;
    const res = await videoResponse(
      media.objectKey,
      media.mimeType,
      request,
      false,
    );
    res.headers.set("cache-control", "private, no-store");
    return res;
  } catch (error) {
    return jsonError(error);
  }
}
