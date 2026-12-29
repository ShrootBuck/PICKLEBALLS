import "server-only";
import { DomainError } from "./errors";
// Neither credentials nor health records belong in request/error logs.
export async function sleepResponse(run: () => Promise<unknown>) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    return Response.json(await run(), { headers });
  } catch (e) {
    const known = e instanceof DomainError || e instanceof SyntaxError;
    const status = e instanceof DomainError ? e.status : known ? 400 : 500;
    if (!known)
      console.error(
        "Sleep request failed",
        e instanceof Error ? e.name : "Unknown",
      );
    return Response.json(
      {
        error:
          e instanceof DomainError
            ? e.message
            : known
              ? "Invalid request."
              : "Could not sync sleep. Please try again.",
      },
      { headers, status },
    );
  }
}
export function bearer(req: Request) {
  return (
    req.headers.get("authorization")?.match(/^Bearer ([^\s]{1,256})$/)?.[1] ??
    ""
  );
}
