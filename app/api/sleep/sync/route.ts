import { readJson } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { bearer, sleepResponse } from "@/lib/sleep-http";
import { syncSleep } from "@/lib/sleep-server";
export function POST(request: Request) {
  return sleepResponse(async () => {
    const key = bearer(request);
    if (!/^[a-f0-9]{64}$/.test(key))
      throw new DomainError("Invalid connection.", 401);
    return syncSleep(key, await readJson(request, 384 * 1024));
  });
}
