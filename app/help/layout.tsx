import type { Metadata } from "next";
import { DashboardShell } from "@/components/layout/dashboard-shell";
export const metadata: Metadata = {
  title: "Help & feedback",
  robots: { index: false, follow: false },
};
export default function HelpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardShell allowWithoutCircle>{children}</DashboardShell>;
}
