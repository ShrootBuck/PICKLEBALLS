import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";

// Reserved in the same transaction as the ticket: retries are free, concurrent
// requests cannot overspend, and deleting an attachment cannot reset the budget.
export async function reserveMessageUpload(
  tx: Prisma.TransactionClient,
  userId: string,
  bytes: number,
) {
  const now = BigInt(Date.now());
  for (const [action, amount, maximum, windowMs, error] of [
    [
      "message-upload-count",
      1,
      100,
      3600_000,
      "You've started 100 uploads this hour. Try again after the hourly allowance resets.",
    ],
    [
      "message-upload-mb",
      Math.ceil(bytes / 1024 ** 2),
      50 * 1024,
      86400_000,
      "You've reached the 50 GB daily upload allowance. Try again after it resets.",
    ],
  ] as const) {
    const key = `app:${action}:${userId}`;
    const since = now - BigInt(windowMs);
    const rows = await tx.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimit" ("id", "key", "count", "lastRequest")
      VALUES (${randomUUID()}, ${key}, ${amount}, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimit"."lastRequest" <= ${since} THEN ${amount} ELSE "RateLimit"."count" + ${amount} END,
        "lastRequest" = CASE WHEN "RateLimit"."lastRequest" <= ${since} THEN ${now} ELSE "RateLimit"."lastRequest" END
      WHERE "RateLimit"."lastRequest" <= ${since} OR "RateLimit"."count" + ${amount} <= ${maximum}
      RETURNING "count"
    `;
    if (!rows.length) throw new DomainError(error, 429);
  }
}

// Reject already-exhausted allowances before asking storage to create a multipart
// upload. The transactional reservation below remains the concurrency authority.
export async function checkMessageUploadBudget(
  tx: Prisma.TransactionClient,
  userId: string,
  bytes: number,
) {
  const rows = await tx.rateLimit.findMany({
    where: {
      key: {
        in: [
          `app:message-upload-count:${userId}`,
          `app:message-upload-mb:${userId}`,
        ],
      },
    },
  });
  for (const row of rows) {
    const count = row.key.includes("message-upload-count:");
    const windowMs = count ? 3600_000 : 86400_000;
    const amount = count ? 1 : Math.ceil(bytes / 1024 ** 2);
    if (
      row.lastRequest > BigInt(Date.now() - windowMs) &&
      row.count + amount > (count ? 100 : 50 * 1024)
    )
      throw new DomainError(
        count
          ? "You've started 100 uploads this hour. Try again after the hourly allowance resets."
          : "You've reached the 50 GB daily upload allowance. Try again after it resets.",
        429,
      );
  }
}
