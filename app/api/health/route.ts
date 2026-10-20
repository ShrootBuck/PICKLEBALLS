import { checkReadiness, isDraining } from "@/lib/readiness";
import { releaseCommit } from "@/lib/release-id";
import { workerRelease } from "@/lib/release-status";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    if (new URL(request.url).searchParams.get("ready") === "1" && isDraining())
      return Response.json(
        { status: "draining" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    await checkReadiness();
    return Response.json(
      {
        status: "ok",
        deployment: releaseCommit,
        // Readiness must not depend on independently rolling worker containers.
        ...(new URL(request.url).searchParams.get("release") === "1"
          ? { worker: await workerRelease(process.env.WORKER_HEALTH_URL) }
          : {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { status: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
