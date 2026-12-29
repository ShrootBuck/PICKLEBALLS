import { bearer, sleepResponse } from "@/lib/sleep-http";
import { publishedSleep } from "@/lib/sleep-server";
export function GET(request: Request) {
  return sleepResponse(() =>
    publishedSleep(
      bearer(request),
      new URL(request.url).searchParams.get("day"),
    ),
  );
}
