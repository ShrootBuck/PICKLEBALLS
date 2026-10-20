import { releaseCommit } from "@/lib/release-id";

export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(
    { release: releaseCommit },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
