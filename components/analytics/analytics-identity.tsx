"use client";

import { useEffect } from "react";
import { initializeAnalytics, posthog } from "@/lib/analytics/client";
import { activateSupportWidget } from "@/lib/posthog-support-client";

export function AnalyticsIdentity({
  user,
  circle,
  release,
  supportHash,
}: {
  user: { id: string; name: string; email: string; createdAt: string } | null;
  circle: { id: string; name: string; role: string } | null;
  release: string | null;
  supportHash: string | null;
}) {
  const userId = user?.id;
  const name = user?.name;
  const email = user?.email;
  const createdAt = user?.createdAt;
  const circleId = circle?.id;
  const circleName = circle?.name;
  const circleRole = circle?.role;
  useEffect(() => {
    if (!initializeAnalytics()) return;
    try {
      // A persisted identity may belong to a previous account on this device.
      if (
        posthog.get_property("pb_user_id") &&
        posthog.get_property("pb_user_id") !== userId
      ) {
        posthog.clearIdentity();
        posthog.reset(true);
      }
      if (userId) {
        posthog.identify(userId, { name, email }, { created_at: createdAt });
        posthog.register({ pb_user_id: userId, release, signed_in: true });
        if (circleId) {
          posthog.group("circle", circleId, { name: circleName });
          posthog.register({ circle_id: circleId, circle_role: circleRole });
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
  }, [
    userId,
    name,
    email,
    createdAt,
    circleId,
    circleName,
    circleRole,
    release,
  ]);
  useEffect(
    () => activateSupportWidget(userId, supportHash),
    [userId, supportHash],
  );
  return null;
}
