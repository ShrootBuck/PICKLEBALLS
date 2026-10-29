"use client";

import { useSyncExternalStore } from "react";
import { initializeAnalytics, posthog } from "@/lib/analytics/client";

type SupportStatus = "loading" | "ready" | "unavailable";
let status: SupportStatus = "loading";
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

/** Only PostHog owns tickets, messages, unread state and the chat interface. */
export function activateSupportWidget(
  userId?: string,
  identityHash?: string | null,
) {
  setStatus("loading");
  if (!initializeAnalytics() || (userId && !identityHash)) {
    setStatus("unavailable");
    return () => {};
  }
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = Date.now() + 20_000;
  try {
    if (userId && identityHash) posthog.setIdentity(userId, identityHash);
    else posthog.clearIdentity();
  } catch {
    setStatus("unavailable");
    return () => {};
  }
  function connect() {
    if (cancelled) return;
    try {
      if (posthog.conversations.isAvailable()) posthog.conversations.show();
      if (
        posthog.conversations.isAvailable() &&
        posthog.conversations.isVisible()
      ) {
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
    cancelled = true;
    clearTimeout(timer);
    try {
      posthog.conversations.hide();
      posthog.clearIdentity();
    } catch {
      /* Navigation and logout must remain usable when the vendor is unavailable. */
    }
  };
}
