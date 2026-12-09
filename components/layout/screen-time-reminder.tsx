"use client";

import { Smartphone, Upload } from "lucide-react";
import { useEffect } from "react";
import { PostScreenTimeButton } from "@/components/screen-time/post-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requestAppRefresh } from "@/lib/app-refresh";
import { screenTimeWeekLabel } from "@/lib/screen-time";

export function ScreenTimeReminder({
  weekStart,
  submitted,
  serverTime,
  nextWeekAt,
}: {
  weekStart: string;
  submitted: boolean;
  serverTime: number;
  nextWeekAt: number;
}) {
  useEffect(() => {
    // Refresh even when hidden after submission, so an open tab notices Sunday
    // in the circle's timezone. Anchor to the server, not the device clock.
    const received = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    const checkWeek = () => {
      clearTimeout(timer);
      const remaining =
        nextWeekAt - serverTime - (performance.now() - received);
      if (remaining <= 0 && document.visibilityState === "visible")
        requestAppRefresh(["screen-time"]);
      timer = setTimeout(
        checkWeek,
        remaining > 0 ? Math.min(remaining, 60_000) : 60_000,
      );
    };
    checkWeek();
    document.addEventListener("visibilitychange", checkWeek);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkWeek);
    };
  }, [nextWeekAt, serverTime]);

  if (submitted) return null;

  return (
    <Alert
      variant="attention"
      className="screen-time-reminder"
      aria-label="Screen time upload required"
      data-slot="screen-time-reminder"
    >
      <div className="screen-time-reminder-copy">
        <p className="screen-time-reminder-label">
          <Smartphone aria-hidden="true" /> Upload required
        </p>
        <AlertTitle>Weekly screenshot due</AlertTitle>
        <AlertDescription>
          <span className="screen-time-reminder-week">
            {screenTimeWeekLabel(weekStart)}
          </span>
        </AlertDescription>
      </div>
      <PostScreenTimeButton average={null} variant="outline" size="lg">
        <Upload data-icon="inline-start" />
        Post screen time
      </PostScreenTimeButton>
    </Alert>
  );
}
