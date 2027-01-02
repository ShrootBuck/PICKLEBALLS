import { after } from "next/server";
import { appleSignInEnabled, auth, googleSignInEnabled } from "@/lib/auth";
import { parseActiveCircleId } from "@/lib/circle-cookie";
import { listMyCircles } from "@/lib/circles";
import { mobileObservation, observeRelease } from "@/lib/client-release";
import type { MobileBootstrap } from "@/lib/mobile-types";
import { getPrisma } from "@/lib/prisma";
import { hasSameOrigin } from "@/lib/request-origin";
import { isReviewMember } from "@/lib/review-peer";
import { isSuperAdmin } from "@/lib/super-admin";

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  const headers = { "Cache-Control": "private, no-store" };
  const providers = {
    apple: appleSignInEnabled,
    google: googleSignInEnabled,
    discord: true,
  };
  if (!session)
    return Response.json(
      {
        viewer: null,
        circles: [],
        activeId: null,
        providers,
        superAdmin: false,
      } satisfies MobileBootstrap,
      { headers },
    );
  if (hasSameOrigin(request)) {
    const observation = mobileObservation(
      request.headers.get("x-pb-ios-release"),
    );
    after(() => observeRelease(session.session.id, observation));
  }
  const [rows, superAdmin, viewer] = await Promise.all([
    listMyCircles(session.user.id),
    isSuperAdmin(session.user.id),
    getPrisma().user.findUniqueOrThrow({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        initials: true,
        image: true,
        primaryColor: true,
      },
    }),
  ]);
  const circles = rows.map(({ circle, role }) => ({
    id: circle.id,
    name: circle.name,
    timeZone: circle.timeZone,
    role,
  }));
  const preferred =
    request.headers.get("x-pb-circle") ??
    parseActiveCircleId(request.headers.get("cookie"));
  const activeId =
    circles.find((circle) => circle.id === preferred)?.id ??
    circles[0]?.id ??
    null;
  return Response.json(
    {
      viewer,
      ...(isReviewMember(viewer.id) ? { demo: true } : {}),
      circles,
      activeId,
      providers,
      superAdmin,
    } satisfies MobileBootstrap,
    { headers },
  );
}
