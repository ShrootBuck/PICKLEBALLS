import "server-only";
import { getPrisma } from "@/lib/prisma";

export const SUPER_ADMIN_DISCORD_ID = "1104218586039455774";

export const superAdminUserFilter = {
  OR: [
    { discordId: SUPER_ADMIN_DISCORD_ID },
    {
      accounts: {
        some: { providerId: "discord", accountId: SUPER_ADMIN_DISCORD_ID },
      },
    },
  ],
};

// Keep this database check independent of Next.js request and page APIs so
// background workers can use the same authorization policy.
// The account link also covers users created before discordId was populated.
export async function isSuperAdmin(userId: string) {
  const match = await getPrisma().user.findFirst({
    where: {
      id: userId,
      ...superAdminUserFilter,
    },
    select: { id: true },
  });
  return match !== null;
}
