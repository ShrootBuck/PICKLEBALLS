"use client";

import { refreshEvent } from "@/lib/app-refresh";
import { LiveRefresh } from "@/lib/live-refresh";
import { realtimeCatchUpEvent, subscribeRealtime } from "@/lib/realtime-client";
import type { RealtimeEvent } from "@/lib/realtime-types";

export function watchRealtime(
  read: () => Promise<void>,
  accepts: (event: RealtimeEvent) => boolean,
  localEvents: string[] = [],
) {
  const queue = new LiveRefresh(
    read,
    () => document.visibilityState !== "hidden" && navigator.onLine,
  );
  const unsubscribe = subscribeRealtime((event) => {
    if (event.type === "ready" || accepts(event)) queue.request();
  });
  const changed = (event: Event) => {
    const detail = (event as CustomEvent<RealtimeEvent>).detail;
    if (event.type !== refreshEvent || !detail || accepts(detail))
      queue.request();
  };
  const events = [realtimeCatchUpEvent, ...localEvents];
  for (const event of events) window.addEventListener(event, changed);
  queue.request();
  return {
    request: queue.request,
    dispose() {
      queue.dispose();
      unsubscribe();
      for (const event of events) window.removeEventListener(event, changed);
    },
  };
}
