import { proofPhotoResponse } from "@/lib/media-access";
import { getRequestMembership } from "@/lib/request";

// Previously loaded feed pages on iOS may still reference this URL.
export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const auth = await getRequestMembership(request.headers);
  if (auth) console.info("ios-compat proof-photo");
  const { id } = await ctx.params;
  const photo =
    auth &&
    (await proofPhotoResponse(
      id,
      auth.membership.circleId,
      auth.session.user.id,
    ));
  return photo || Response.json({ error: "Not found." }, { status: 404 });
}
