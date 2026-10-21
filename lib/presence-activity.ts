import type { ConnectedPresence } from "@/lib/realtime-presence";

export const presenceIdleMs = 5 * 60_000;

/** Automatic only: activity and visibility are the inputs, with no saved preference. */
export function installPresenceActivity(
  send: (status: ConnectedPresence) => void,
) {
  let lastActivity = Date.now();
  let lastSent: ConnectedPresence | undefined;
  let enabled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    clearTimeout(timer);
    const remaining = presenceIdleMs - (Date.now() - lastActivity);
    const status =
      document.visibilityState === "hidden" || remaining <= 0
        ? "idle"
        : "online";
    if (enabled && status !== lastSent) {
      lastSent = status;
      send(status);
    }
    if (document.visibilityState !== "hidden" && remaining > 0)
      timer = setTimeout(update, remaining);
  };
  const activity = () => {
    if (document.visibilityState === "hidden") return;
    lastActivity = Date.now();
    update();
  };
  const visibility = () => {
    if (document.visibilityState !== "hidden") lastActivity = Date.now();
    update();
  };
  const events = [
    "pointerdown",
    "pointermove",
    "keydown",
    "wheel",
    "touchstart",
  ] as const;
  for (const event of events)
    window.addEventListener(event, activity, { passive: true, capture: true });
  window.addEventListener("focus", visibility);
  document.addEventListener("visibilitychange", visibility);
  update();
  return {
    ready(supported: boolean) {
      enabled = supported;
      lastSent = undefined;
      update();
    },
    dispose() {
      clearTimeout(timer);
      for (const event of events)
        window.removeEventListener(event, activity, { capture: true });
      window.removeEventListener("focus", visibility);
      document.removeEventListener("visibilitychange", visibility);
    },
  };
}
