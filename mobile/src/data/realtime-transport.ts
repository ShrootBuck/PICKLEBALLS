import {
  type RealtimeEvent,
  realtimeEventSchema,
} from "../../../lib/realtime-types";

export type RealtimeStatus =
  | "connecting"
  | "live"
  | "retry"
  | "offline"
  | "paused";
export type CatchUpReason =
  | "ready"
  | "reconnected"
  | "network"
  | "foreground"
  | "fallback";

export interface RealtimeCallbacks {
  onFrame: (event: RealtimeEvent) => void;
  onCatchUp: (reason: CatchUpReason) => void;
  onStatus?: (status: RealtimeStatus, elapsedMs: number) => void;
}

type Headers = Record<string, string>;
interface TransportOptions extends RealtimeCallbacks {
  getHeaders: () => Promise<Headers>;
  open: (headers: Headers) => WebSocket;
}
type Network = {
  type?: string;
  isConnected?: boolean;
  isInternetReachable?: boolean;
};

/** Keep the keychain read, socket and all timers tied to one foreground session.
 * A socket isn't live until the server's database listener is ready. */
export function createRealtimeTransport(options: TransportOptions) {
  let active: boolean | undefined;
  let online = true;
  let network: string | undefined;
  let stopped = false;
  let started = false;
  let epoch = 0;
  let attempt = 0;
  let socket: WebSocket | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let fallback: ReturnType<typeof setTimeout> | undefined;

  function closeSocket() {
    ++epoch;
    clearTimeout(watchdog);
    clearTimeout(retry);
    const old = socket;
    socket = undefined;
    old?.close();
  }

  function pause() {
    closeSocket();
    clearTimeout(fallback);
    fallback = undefined;
  }

  function dispose() {
    stopped = true;
    pause();
  }

  // Keep reads working on networks that block upgrades. This timer spans
  // retries but never runs while live, offline, signed out or backgrounded.
  function scheduleFallback(delay: number) {
    if (fallback !== undefined) return;
    fallback = setTimeout(() => {
      fallback = undefined;
      scheduleFallback(30_000);
      options.onCatchUp("fallback");
    }, delay);
  }

  async function connect(reason: CatchUpReason) {
    const id = ++epoch;
    const start = Date.now();
    const status = (state: RealtimeStatus) =>
      options.onStatus?.(state, Date.now() - start);
    const reconnect = () => {
      if (id !== epoch) return;
      closeSocket();
      const delay = Math.min(20_000, 500 * 2 ** Math.min(attempt++, 6));
      retry = setTimeout(
        () => void connect("reconnected"),
        delay * (0.75 + Math.random() / 4),
      );
      scheduleFallback(1200);
      status("retry");
    };
    const signOut = () => {
      dispose();
      options.onFrame({ type: "signed-out" });
    };

    status("connecting");
    // Include slow credential reads and stuck upgrades in the ready timeout.
    watchdog = setTimeout(reconnect, 12_000);
    let current: WebSocket;
    try {
      const headers = await options.getHeaders();
      if (id !== epoch) return;
      current = options.open(headers);
    } catch {
      reconnect();
      return;
    }
    socket = current;
    let ready = false;
    current.onmessage = ({ data }) => {
      if (epoch !== id || typeof data !== "string") return;
      let frame: RealtimeEvent;
      try {
        const result = realtimeEventSchema.safeParse(JSON.parse(data));
        if (!result.success) return;
        frame = result.data;
      } catch {
        return;
      }
      if (frame.type === "signed-out") return signOut();
      if (frame.type === "reconnect") return reconnect();
      if (frame.type === "ready") {
        if (ready) return;
        ready = true;
        clearTimeout(fallback);
        fallback = undefined;
        try {
          current.send(JSON.stringify({ type: "presence", status: "online" }));
        } catch {
          reconnect();
          return;
        }
      }
      if (ready) {
        // Server pings every 15s. Native WebSocket answers control pings.
        // Only reset backoff after a stable connection, not a ready/close loop.
        clearTimeout(watchdog);
        watchdog = setTimeout(reconnect, 45_000);
        if (frame.type === "ping") attempt = 0;
      }
      if (frame.type === "ready") {
        status("live");
        options.onCatchUp(reason);
      } else if (frame.type !== "ping") options.onFrame(frame);
    };
    current.onclose = (event) => {
      if (epoch !== id) return;
      if (event.code === 4001) signOut();
      else reconnect();
    };
    current.onerror = reconnect;
  }

  function reset(reason: CatchUpReason) {
    pause();
    if (!active || !online) {
      options.onStatus?.(active ? "offline" : "paused", 0);
      return;
    }
    started = true;
    attempt = 0;
    scheduleFallback(1200);
    void connect(reason);
  }

  return {
    setActive(next: boolean) {
      if (stopped || active === next) return;
      active = next;
      reset(started ? "foreground" : "ready");
    },
    setNetwork(next: Network) {
      if (stopped) return;
      const available =
        next.isConnected !== false &&
        next.isInternetReachable !== false &&
        next.type !== "NONE";
      const changed =
        available !== online || (network && next.type && network !== next.type);
      online = available;
      network = next.type ?? network;
      if (active && changed) reset("network");
    },
    dispose,
  };
}
