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
