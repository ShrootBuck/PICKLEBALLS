import type { Metadata } from "next";
import { PomodoroTimer } from "@/components/pomodoro/pomodoro-timer";
import { requirePageMembership } from "@/lib/request";

export const metadata: Metadata = { title: "Pomodoro" };

export default async function PomodoroPage() {
  await requirePageMembership();
  return <PomodoroTimer />;
}
