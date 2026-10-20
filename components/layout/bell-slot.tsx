import { NotificationBell } from "@/components/layout/notification-bell";

// One client reader owns inbox snapshots, including the closed bell's badge.
export function BellSlot({
  circleId,
  userId,
}: {
  circleId: string;
  userId: string;
}) {
  return <NotificationBell key={`${userId}:${circleId}`} circleId={circleId} />;
}
