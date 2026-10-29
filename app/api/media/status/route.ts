import { instrumentRoute } from "@/lib/analytics/route";
import { getPrisma } from "@/lib/prisma";
import { getRequestMembership } from "@/lib/request";

async function handleGET(request: Request) {
  const auth = await getRequestMembership(request.headers);
  if (!auth) return Response.json({ error: "Sign in first." }, { status: 401 });
  const ids = new URL(request.url).searchParams.getAll("id").slice(0, 10);
  const media = await getPrisma().mediaUpload.findMany({
    where: {
      id: { in: ids },
      ...ownedMediaScope(auth.session.user.id, auth.membership.circleId),
    },
    select: { id: true, ready: true, progress: true, processingError: true },
  });
  return Response.json(
    { media },
    { headers: { "cache-control": "private, no-store" } },
  );
}

import { ownedMediaScope } from "@/lib/media-access";

export const GET = instrumentRoute("/api/media/status", handleGET);
