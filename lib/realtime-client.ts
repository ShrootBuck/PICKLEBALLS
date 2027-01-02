"use client";

import { observeDeployment } from "@/lib/deployment-client";
import {
  RealtimeConnection,
  type RealtimeStatus,
} from "@/lib/realtime-connection";
import type { RealtimeCommand } from "@/lib/realtime-protocol";
import type { RealtimeEvent } from "@/lib/realtime-types";

let connection: RealtimeConnection | null = null;

export function openRealtime(
  url: string,
  onStatus: (status: RealtimeStatus) => void,
  verifySession: () => void,
) {
  const current = new RealtimeConnection(
    url,
    (frame) => {
      if (frame.type === "ready") observeDeployment(frame.release);
      dispatchRealtime(frame);
    },
    onStatus,
    verifySession,
  );
  connection = current;
  return {
    setActive: (active: boolean, online: boolean) =>
      current.setActive(active, online),
    dispose() {
      current.dispose();
      if (connection === current) connection = null;
    },
  };
}

export const sendRealtime = (command: RealtimeCommand) =>
  connection?.send(command) ?? false;
const eventName = "pb:realtime";
// HTTP reconciliation while the socket is unavailable. This never claims that
// the connection is live and also wakes readers of specialized event types.
export const realtimeCatchUpEvent = "pb:realtime-catch-up";
export function dispatchRealtime(event: RealtimeEvent) {
  window.dispatchEvent(new CustomEvent(eventName, { detail: event }));
}
export function subscribeRealtime(listener: (event: RealtimeEvent) => void) {
  const receive = (event: Event) =>
    listener((event as CustomEvent<RealtimeEvent>).detail);
  window.addEventListener(eventName, receive);
  return () => window.removeEventListener(eventName, receive);
}
