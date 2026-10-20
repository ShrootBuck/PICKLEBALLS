"use client";

import { createContext, useContext, useEffect, useState } from "react";
import {
  openRealtime,
  realtimeCatchUpEvent,
  subscribeRealtime,
} from "@/lib/realtime-client";
import type { RealtimeStatus as Status } from "@/lib/realtime-connection";
import { installRealtimeRecovery } from "@/lib/realtime-recovery";

const Context = createContext<Status>("connecting");
export const useRealtimeStatus = () => useContext(Context);

export function RealtimeProvider({
  userId,
  children,
}: {
  userId: string | null;
  children: React.ReactNode;
}) {
  const [status, setStatus] = useState<Status>("connecting");
  useEffect(() => installRealtimeRecovery(userId), [userId]);
  useEffect(() => {
    if (!userId || (status !== "connecting" && status !== "reconnecting"))
      return;
    // A proxy can block WebSockets while ordinary requests still work. Keep
    // data usable in that case without polling on a healthy connection.
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden" && navigator.onLine)
        window.dispatchEvent(new Event(realtimeCatchUpEvent));
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [status, userId]);
  useEffect(() => {
    if (!userId) return;
    let disposed = false;
    let lastSessionCheck = 0;
    const verifySession = () => {
      if (Date.now() - lastSessionCheck < 30_000) return;
      lastSessionCheck = Date.now();
      // A failed HTTP upgrade cannot expose its 401 status to browser JS.
      void fetch("/api/auth/get-session", {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      })
        .then(async (response) => {
          if (response.ok && !(await response.json()) && !disposed)
            window.location.assign("/sign-in");
        })
        .catch(() => {});
    };
    const url = new URL("/api/realtime", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const connection = openRealtime(url.href, setStatus, verifySession);
    const unsubscribe = subscribeRealtime((event) => {
      // Session revocation must not wait behind a pending deployment upgrade.
      if (event.type === "signed-out") window.location.assign("/sign-in");
    });
    const connect = () =>
      connection.setActive(
        document.visibilityState !== "hidden",
        navigator.onLine,
      );
    const pagehide = () => connection.setActive(false, navigator.onLine);
    connect();
    document.addEventListener("visibilitychange", connect);
    window.addEventListener("online", connect);
    window.addEventListener("offline", connect);
    window.addEventListener("pageshow", connect);
    window.addEventListener("pagehide", pagehide);
    return () => {
      disposed = true;
      connection.dispose();
      unsubscribe();
      document.removeEventListener("visibilitychange", connect);
      window.removeEventListener("online", connect);
      window.removeEventListener("offline", connect);
      window.removeEventListener("pageshow", connect);
      window.removeEventListener("pagehide", pagehide);
    };
  }, [userId]);
  return (
    <Context value={status}>
      <span hidden data-realtime-connection={status} />
      {children}
    </Context>
  );
}

export function RealtimeStatus() {
  const status = useRealtimeStatus();
  return (
    <output
      className="text-xs text-muted-foreground"
      data-realtime-status={status}
    >
      {status === "live"
        ? "Live"
        : status === "offline"
          ? "Offline"
          : status === "paused"
            ? "Paused"
            : status === "connecting"
              ? "Connecting…"
              : "Reconnecting…"}
    </output>
  );
}

export function RealtimeNotice() {
  const status = useRealtimeStatus();
  if (status !== "offline" && status !== "reconnecting") return null;
  return (
    <div className="shrink-0 border-b bg-muted px-4 py-1.5">
      <RealtimeStatus />
    </div>
  );
}
