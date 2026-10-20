import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";
import { requireSession } from "@/lib/request";
import { isSuperAdmin as checkSuperAdmin } from "@/lib/super-admin-policy";

export {
  SUPER_ADMIN_DISCORD_ID,
  superAdminUserFilter,
} from "@/lib/super-admin-policy";

export const isSuperAdmin = cache(checkSuperAdmin);

// Responds with 404 so the console's existence is not revealed to others.
export async function requireSuperAdmin() {
  const { session } = await requireSession();
  if (!(await isSuperAdmin(session.user.id))) notFound();
  return { session };
}
