import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

import { visibility } from "@/lib/moderation";
import { getPrisma } from "@/lib/prisma";
import { immutableImageResponse } from "@/lib/r2";
import { getRequestMembership } from "@/lib/request";

export const runtime = "nodejs";

async function handleGET(
  request: Request,
  context: RouteContext<"/api/proofs/[id]/image">,
) {
  const auth = await getRequestMembership(request.headers);
  if (!auth) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { id } = await context.params;
  const hidden = await visibility(
    auth.session.user.id,
    auth.membership.circleId,
  );
  const image = await getPrisma().taskProofImage.findFirst({
    where: {
      proofId: id,
      proof: {
        post: {
          circleId: auth.membership.circleId,
          authorId: { notIn: hidden.users },
          id: { notIn: hidden.ids("post") },
        },
      },
    },
  });
  if (!image)
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (image.objectKey)
    return immutableImageResponse(image.objectKey, image.mimeType);
  if (!image.data)
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  // Each upload gets a new proof ID; bytes at this URL never change.
  const etag = `"proof-${id}-${createHash("sha256").update(image.data).digest("hex").slice(0, 32)}"`;
  const headers: Record<string, string> = {
    "content-type": image.mimeType,
    "cache-control": "private, max-age=31536000, immutable",
    etag,
    "last-modified": image.createdAt.toUTCString(),
    "content-length": String(image.sizeBytes),
    "x-content-type-options": "nosniff",
  };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(image.data, { headers });
}

export const GET = handleGET;
