import { auth } from "@/lib/auth";
import { observeRelease, webBuild } from "@/lib/client-release";
import { releaseCommit } from "@/lib/release-id";
import { hasSameOrigin } from "@/lib/request-origin";

export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(
    { release: releaseCommit },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return new Response(null, { status: 403 });
  const build = webBuild.safeParse(request.headers.get("x-pb-web-release"));
  if (!build.success) return new Response(null, { status: 400 });
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return new Response(null, { status: 401 });
  await observeRelease(session.session.id, {
    platform: "web",
    build: build.data,
  });
  return new Response(null, { status: 204 });
}
