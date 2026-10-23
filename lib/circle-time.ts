import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { getPrisma } from "@/lib/prisma";

export async function circleTimeZone(
  circleId: string,
  db: Prisma.TransactionClient = getPrisma(),
) {
  const circle = await db.circle.findUnique({
    where: { id: circleId },
    select: { timeZone: true },
  });
  if (!circle) throw new DomainError("Circle not found.", 404);
  return circle.timeZone;
}

// Generation 1/2 workers interpret every circle as the original zone. Do not
// expose new calendars until both have drained, and fence their later restart.
// Transaction locks close the race with enterGeneration in deploy/run.mjs.
export async function requireTimeZoneRuntime(tx: Prisma.TransactionClient) {
  for (const generation of [1, 2]) {
    const [lock] = await tx.$queryRaw<
      { acquired: boolean }[]
    >`SELECT pg_try_advisory_xact_lock(706270, ${generation}::integer) AS acquired`;
    if (!lock.acquired)
      throw new DomainError(
        "Time zone support is finishing its rollout. Try again in a moment.",
        409,
      );
  }
  await tx.$executeRaw`UPDATE "DeploymentCompatibility" SET "minimumGeneration" = GREATEST("minimumGeneration", 3) WHERE id = 1`;
}
