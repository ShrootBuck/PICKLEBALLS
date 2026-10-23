"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { requestAppRefresh } from "@/lib/app-refresh";
import { browserTimeZone, dateKey, dayDueAt } from "@/lib/time";

const CircleZone = createContext<string | null>(null);
const ViewerZone = createContext("UTC");

export function ViewerTimeZoneProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [timeZone, setTimeZone] = useState("UTC");
  useEffect(() => {
    setTimeZone(browserTimeZone());
  }, []);
  return <ViewerZone value={timeZone}>{children}</ViewerZone>;
}

export function TimeZoneProvider({
  timeZone,
  children,
}: {
  timeZone: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const now = new Date();
      const end = dayDueAt(dateKey(timeZone, now), timeZone);
      if (!end) return;
      timer = setTimeout(
        () => {
          requestAppRefresh();
          schedule();
        },
        Math.max(1000, end.getTime() - now.getTime() + 1),
      );
    }
    schedule();
    return () => clearTimeout(timer);
  }, [timeZone]);
  return <CircleZone value={timeZone}>{children}</CircleZone>;
}

export function useViewerTimeZone() {
  return useContext(ViewerZone);
}
export function useTimeZone() {
  const circle = useContext(CircleZone);
  const viewer = useViewerTimeZone();
  return circle ?? viewer;
}
