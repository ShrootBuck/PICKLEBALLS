import { z } from "zod";
import { jsonError, readJson } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import {
  moderateReport,
  moderationTarget,
  safetyState,
} from "@/lib/moderation";
import { blockChanged, reportsChanged } from "@/lib/moderation-realtime";
import { moderationKinds, reportReasons } from "@/lib/moderation-types";
import { getPrisma } from "@/lib/prisma";
import { limitAction } from "@/lib/rate-limit";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";

const id = z.string().min(1).max(100);
const target = z.object({ kind: z.enum(moderationKinds), id });
const action = z.discriminatedUnion("action", [
  target.extend({ action: z.literal("report"), reason: z.enum(reportReasons) }),
  target.extend({ action: z.literal("block") }),
  z.object({ action: z.literal("unblock"), id }),
  z.object({
    action: z.literal("resolve"),
    id,
    decision: z.enum(["HIDDEN", "DISMISSED"]),
  }),
]);

export async function GET(request: Request) {
  try {
    const auth = await getRequestMembership(request.headers);
    if (!auth) throw new DomainError("Sign in to a circle first.", 401);
    return Response.json(
      await safetyState(
        auth.session.user.id,
        auth.membership.circleId,
        auth.membership.role === "OWNER",
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!hasSameOrigin(request)) throw new DomainError("Bad origin.", 403);
    const auth = await getRequestMembership(request.headers);
    if (!auth) throw new DomainError("Sign in to a circle first.", 401);
    const parsed = action.safeParse(await readJson(request, 2048));
    if (!parsed.success) throw new DomainError("Invalid moderation request.");
    const a = parsed.data,
      viewer = auth.session.user.id,
      circle = auth.membership.circleId,
      db = getPrisma();
    await limitAction(viewer, "moderation", 45, 60_000);
    if (a.action === "resolve") {
      await moderateReport(
        viewer,
        circle,
        auth.membership.role === "OWNER",
        a.id,
        a.decision,
      );
    } else {
      await db.$transaction(async (tx) => {
        if (a.action === "unblock") {
          const result = await tx.userBlock.deleteMany({
            where: { blockerId: viewer, blockedId: a.id },
          });
          if (result.count) await blockChanged(tx, viewer, a.id);
          return;
        }
        const t = await moderationTarget(circle, a.kind, a.id, tx);
        if (!t || t.authorId === viewer)
          throw new DomainError("Content unavailable.", 404);
        if (a.action === "block") {
          const result = await tx.userBlock.createMany({
            data: { blockerId: viewer, blockedId: t.authorId },
            skipDuplicates: true,
          });
          if (result.count) await blockChanged(tx, viewer, t.authorId);
          return;
        }
        const result = await tx.contentReport.createMany({
          data: {
            reporterId: viewer,
            circleId: circle,
            authorId: t.authorId,
            targetKind: a.kind,
            targetId: a.id,
            reason: a.reason,
          },
          skipDuplicates: true,
        });
        if (result.count)
          await reportsChanged(tx, circle, t.authorId, [viewer], false);
      });
    }
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
