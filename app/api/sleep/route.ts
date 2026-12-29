// Older clients still have the sleep screen during the rollout.
function retired() {
  return Response.json(
    { error: "Sleep tracking has ended." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}

export const GET = retired;
export const POST = retired;
export const DELETE = retired;
