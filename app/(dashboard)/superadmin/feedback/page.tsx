import { SupportWorkspace } from "@/components/support/support-workspace";
import { requireSuperAdmin } from "@/lib/super-admin";
import { supportList } from "@/lib/support";
export const metadata = { title: "Feedback inbox" };
export default async function FeedbackInbox() {
  const { session } = await requireSuperAdmin();
  const initialList = await supportList(
    { userId: session.user.id, admin: true },
    { filter: "needs-reply" },
  );
  return (
    <SupportWorkspace
      viewerId={session.user.id}
      admin
      initialList={initialList}
    />
  );
}
