"use client";

import { useSyncExternalStore } from "react";
import { initializeAnalytics, posthog } from "@/lib/analytics/client";

type SupportStatus = "loading" | "ready" | "unavailable";
let status: SupportStatus = "loading";
let sessionVersion = 0;
export const supportSessionVersion = () => sessionVersion;
export const getSupportApi = () => posthog.conversations;

const openListeners = new Set<() => void>();
export function openSupportChat() {
  for (const listener of openListeners) listener();
}
export function onSupportOpen(listener: () => void) {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}
const listeners = new Set<() => void>();
function setStatus(next: SupportStatus) {
  if (status === next) return;
  status = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export function useSupportStatus() {
  return useSyncExternalStore(
    subscribe,
    () => status,
    () => "loading",
  );
}

/** PostHog owns ticket storage and identity; Pickle Balls renders the interface. */
export function activateSupportWidget(
  userId?: string,
  identityHash?: string | null,
) {
  sessionVersion++;
  setStatus("loading");
  if (!initializeAnalytics() || (userId && !identityHash)) {
    setStatus("unavailable");
    return () => {};
  }
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Native widget initialization can finish after isAvailable() turns true.
  // Remove that late host through the public API before it can own the UI.
  const observer =
    typeof MutationObserver !== "undefined" && typeof document !== "undefined"
      ? new MutationObserver(() => {
          try {
            if (!cancelled && posthog.conversations.isVisible())
              posthog.conversations.hide();
          } catch {
            /* The vendor cannot break the app's DOM updates. */
          }
        })
      : undefined;
  observer?.observe(document.body, { childList: true });
  const deadline = Date.now() + 20_000;
  try {
    if (userId && identityHash) posthog.setIdentity(userId, identityHash);
    else posthog.clearIdentity();
  } catch {
    observer?.disconnect();
    setStatus("unavailable");
    return () => {};
  }
  function connect() {
    if (cancelled) return;
    try {
      if (posthog.conversations.isAvailable()) {
        posthog.conversations.hide();
        setStatus("ready");
        return;
      }
      if (Date.now() < deadline) timer = setTimeout(connect, 250);
      else setStatus("unavailable");
    } catch {
      setStatus("unavailable");
    }
  }
  connect();
  return () => {
    sessionVersion++;
    setStatus("loading");
    cancelled = true;
    clearTimeout(timer);
    observer?.disconnect();
    try {
      posthog.conversations.hide();
      posthog.clearIdentity();
    } catch {
      /* Navigation and logout must remain usable when the vendor is unavailable. */
    }
  };
}
