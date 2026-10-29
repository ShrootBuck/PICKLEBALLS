import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/super-admin";
export const metadata = { title: "Support inbox" };
export default async function FeedbackInbox() {
  await requireSuperAdmin();
  redirect("https://us.posthog.com/project/695530/support/tickets");
}
