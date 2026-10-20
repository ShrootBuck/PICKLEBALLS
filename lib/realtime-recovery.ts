"use client";

import { refreshEvent } from "@/lib/app-refresh";
import { dispatchRealtime, realtimeCatchUpEvent } from "@/lib/realtime-client";
import { realtimeEventSchema } from "@/lib/realtime-types";

// One browser lifecycle and cross-tab recovery source, shared by every reader.
// Readers coalesce catch-up with ready/invalidations through LiveRefresh.
export function installRealtimeRecovery(userId: string | null) {
  let channel: BroadcastChannel | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const catchUp = () => {
    if (document.visibilityState === "hidden" || !navigator.onLine || timer)
      return;
    timer = setTimeout(() => {
      timer = undefined;
      window.dispatchEvent(new Event(realtimeCatchUpEvent));
    }, 100);
  };
  try {
    channel = new BroadcastChannel("pb:data-changed:v2");
    channel.onmessage = ({ data }) => {
      if (data?.userId !== userId) return;
      const parsed = realtimeEventSchema.safeParse(data.event);
      if (parsed.success && parsed.data.type === "refresh")
        dispatchRealtime(parsed.data);
    };
  } catch {
    /* Local updates and socket catch-up still work. */
  }
  const changed = (event: Event) => {
    try {
      channel?.postMessage({
        userId,
        event: (event as CustomEvent).detail ?? { type: "refresh" },
      });
    } catch {
      /* Storage restrictions must not break successful writes. */
    }
  };
  const events = ["focus", "online", "pageshow"];
  for (const event of events) window.addEventListener(event, catchUp);
  document.addEventListener("visibilitychange", catchUp);
  window.addEventListener(refreshEvent, changed);
  return () => {
    clearTimeout(timer);
    channel?.close();
    for (const event of events) window.removeEventListener(event, catchUp);
    document.removeEventListener("visibilitychange", catchUp);
    window.removeEventListener(refreshEvent, changed);
  };
}
