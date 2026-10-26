"use client";

import { Smartphone, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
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
        <AlertTitle>Your screen time report is missing.</AlertTitle>
        <AlertDescription>
          <span className="screen-time-reminder-week">
            {screenTimeWeekLabel(weekStart)}
          </span>
          <span>
            This banner stays until you submit last week's screenshot.
          </span>
        </AlertDescription>
      </div>
      <Link
        href="/screen-time#upload"
        scroll={false}
        className={buttonVariants({ variant: "outline", size: "lg" })}
        onNavigate={(event) => {
          // Repeated clicks on the same hash must still reveal the upload form
          // after the member has scrolled away from it.
          if (
            window.location.pathname === "/screen-time" &&
            !window.location.search
          ) {
            const upload = document.getElementById("upload");
            const scroller = upload?.closest<HTMLElement>(
              '[data-slot="app-scroll"]',
            );
            if (upload && scroller) {
              if (window.location.hash === "#upload") event.preventDefault();
              scroller.scrollTop +=
                upload.getBoundingClientRect().top -
                scroller.getBoundingClientRect().top;
            }
          }
        }}
      >
        <Upload data-icon="inline-start" />
        Upload screen time
      </Link>
    </Alert>
  );
}
