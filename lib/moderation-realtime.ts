import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { RealtimeResource } from "@/lib/realtime-resources";
import { superAdminUserFilter } from "@/lib/super-admin-policy";

// A block or moderation decision changes which rows are visible without
// editing the rows themselves. Send only invalidations, in the transaction
// that changes access, so a failed write cannot announce a change.
async function invalidate(
  tx: Prisma.TransactionClient,
  scope: "user" | "circle",
  ids: string[],
  resources: RealtimeResource[],
) {
  if (!ids.length) return;
  await tx.$executeRaw`
    SELECT pb_realtime_invalidate(${scope}, target, ARRAY[${Prisma.join(resources)}]::text[])
    FROM unnest(ARRAY[${Prisma.join(ids)}]::text[]) AS audience(target)
  `;
}

const content: RealtimeResource[] = [
  "feed",
  "comments",
  "tasks",
  "notifications",
  "screen-time",
];

export function blockChanged(
  tx: Prisma.TransactionClient,
  blocker: string,
  blocked: string,
) {
  return invalidate(
    tx,
    "user",
    [blocker, blocked],
    [...content, "profile", "activity", "streaks", "sleep"],
  );
}

export async function reportsChanged(
  tx: Prisma.TransactionClient,
  circleId: string,
  authorId: string,
  reporters: string[],
  hidden: boolean,
) {
  // Pending and dismissed reports are private to reporters and moderators.
  // Only hiding an item for everyone changes the rest of the circle's feed.
  if (hidden) await invalidate(tx, "circle", [circleId], content);
  else await invalidate(tx, "user", reporters, content);
  const moderators = await tx.user.findMany({
    where: {
      OR: [
        superAdminUserFilter,
        {
          id: { not: authorId },
          memberships: { some: { circleId, role: "OWNER" } },
        },
      ],
    },
    select: { id: true },
  });
  await invalidate(
    tx,
    "user",
    moderators.map((user) => user.id),
    ["moderation"],
  );
}
