"use client";

import { useEffect } from "react";
import { initializeAnalytics, posthog } from "@/lib/analytics/client";

export function AnalyticsIdentity({
  user,
  circle,
  release,
}: {
  user: { id: string; name: string; email: string; createdAt: string } | null;
  circle: { id: string; name: string; role: string } | null;
  release: string | null;
}) {
  useEffect(() => {
    if (!initializeAnalytics()) return;
    try {
      // A persisted identity may belong to a previous account on this device.
      if (
        posthog.get_property("pb_user_id") &&
        posthog.get_property("pb_user_id") !== user?.id
      )
        posthog.reset(true);
      if (user) {
        posthog.identify(
          user.id,
          { name: user.name, email: user.email },
          { created_at: user.createdAt },
        );
        posthog.register({ pb_user_id: user.id, release, signed_in: true });
        if (circle) {
          posthog.group("circle", circle.id, { name: circle.name });
          posthog.register({ circle_id: circle.id, circle_role: circle.role });
        } else {
          posthog.resetGroups();
          posthog.unregister("circle_id");
          posthog.unregister("circle_role");
        }
      } else {
        posthog.register({ release, signed_in: false });
      }
    } catch {
      /* Analytics cannot break rendering or sign-out. */
    }
  }, [user, circle, release]);
  return null;
}
