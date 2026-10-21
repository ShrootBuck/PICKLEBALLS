"use client";

import { useUserPresence } from "@/components/layout/realtime-provider";
import { AvatarBadge } from "@/components/ui/avatar";

const labels = {
  online: "Online",
  idle: "Idle",
  offline: "Offline",
  unknown: "Status unavailable",
};

export function UserPresence({
  userId,
  large = false,
}: {
  userId: string;
  large?: boolean;
}) {
  const status = useUserPresence(userId);
  if (status === "unknown") return null;
  return (
    <AvatarBadge
      className="presence-dot"
      data-presence={status}
      data-presence-user={userId}
      data-large={large || undefined}
      role="img"
      aria-label={labels[status]}
      title={labels[status]}
    />
  );
}

export function UserPresenceLabel({ userId }: { userId: string }) {
  const status = useUserPresence(userId);
  return <span data-presence-label={status}>{labels[status]}</span>;
}
