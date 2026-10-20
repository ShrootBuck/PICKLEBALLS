"use client";
import { useEffect, useRef, useState } from "react";
import { appFetch } from "@/lib/app-refresh";
import { supportChangedEvent } from "@/lib/support-types";
import { watchRealtime } from "@/lib/watch-realtime";

export async function supportFetch<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const response = await appFetch(url, {
    ...init,
    cache: "no-store",
    signal: init?.signal ?? AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      body?.error ||
        "Could not connect. Your message has not been cleared. Try again.",
    );
  return body as T;
}
export async function supportMutation<T>(
  url: string,
  body: unknown,
  method = "POST",
) {
  const result = await supportFetch<T>(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  window.dispatchEvent(new Event(supportChangedEvent));
  return result;
}
export function useSupportUnread() {
  const [counts, setCounts] = useState({
    unread: 0,
    teamUnread: 0,
    admin: false,
  });
  useEffect(() => {
    let active = true;
    const live = watchRealtime(
      async () => {
        const value = await supportFetch<typeof counts>("/api/support/unread");
        if (active) setCounts(value);
      },
      (event) => event.type === "support",
      [supportChangedEvent],
    );
    return () => {
      active = false;
      live.dispose();
    };
  }, []);
  return counts;
}

export function useSupportDraft<T>(key: string, empty: T) {
  const initial = useRef(empty);
  const [draft, setDraft] = useState(empty);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) setDraft({ ...initial.current, ...JSON.parse(saved) });
    } catch {
      /* Storage is optional; the current draft remains usable. */
    }
    setLoaded(true);
    // A new thread or composer mode remounts this hook with its own key.
  }, [key]);
  useEffect(() => {
    if (!loaded) return;
    try {
      sessionStorage.setItem(key, JSON.stringify(draft));
    } catch {
      /* Keep the in-memory draft. */
    }
  }, [draft, key, loaded]);
  return [draft, setDraft, loaded] as const;
}
