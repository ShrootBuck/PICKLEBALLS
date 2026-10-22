import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/super-admin";

export default async function SuperAdminPage() {
  await requireSuperAdmin();
  redirect("/superadmin/feedback");
}
