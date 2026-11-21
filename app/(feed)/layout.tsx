import AppLayout from "@/app/(app)/layout";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export { metadata, viewport } from "@/app/site-design";

// Crossing this document boundary unloads the ad script when leaving the feed.
export default function FeedLayout({ children }: LayoutProps<"/">) {
  return (
    <AppLayout>
      <DashboardShell>{children}</DashboardShell>
    </AppLayout>
  );
}
