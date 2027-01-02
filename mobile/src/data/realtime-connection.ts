import { addNetworkStateListener, getNetworkStateAsync } from "expo-network";
import { AppState, Platform } from "react-native";
import { apiOrigin, credentials } from "./api";
import {
  createRealtimeTransport,
  type RealtimeCallbacks,
} from "./realtime-transport";

export function startRealtime({
  circleId,
  ...callbacks
}: RealtimeCallbacks & { circleId?: string }) {
  const url = `${apiOrigin.replace(/^http/, "ws")}/api/realtime`;
  // React Native extends the DOM constructor with a third options argument.
  const NativeSocket = WebSocket as typeof WebSocket & {
    new (
      url: string,
      protocols: undefined,
      options: { headers: Record<string, string> },
    ): WebSocket;
  };
  const transport = createRealtimeTransport({
    ...callbacks,
    // Re-read session credentials on each attempt. The server subscribes by
    // user and tags circle events, so don't add a second active-circle cookie.
    getHeaders: () => credentials(circleId),
    open: (headers) =>
      Platform.OS === "web"
        ? new WebSocket(url)
        : new NativeSocket(url, undefined, { headers }),
  });

  let foreground: boolean | undefined;
  let revision = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  const network = addNetworkStateListener((state) => {
    ++revision;
    clearTimeout(wait);
    transport.setNetwork(state);
    if (foreground) transport.setActive(true);
  });
  const activate = (active: boolean) => {
    if (active === foreground) return;
    foreground = active;
    const ticket = ++revision;
    clearTimeout(wait);
    if (!active) return transport.setActive(false);
    // Check on launch and resume, before opening a socket on an offline phone.
    // A delayed reachability probe must not block a healthy connection.
    wait = setTimeout(() => transport.setActive(true), 250);
    void getNetworkStateAsync().then(
      (state) => {
        if (revision !== ticket) return;
        clearTimeout(wait);
        transport.setNetwork(state);
        transport.setActive(true);
      },
      () => {
        // Keep the timeout above and let the socket watchdog handle recovery.
      },
    );
  };
  const app = AppState.addEventListener("change", (state) =>
    activate(state === "active"),
  );
  activate(AppState.currentState == null || AppState.currentState === "active");

  return () => {
    ++revision;
    clearTimeout(wait);
    network.remove();
    app.remove();
    transport.dispose();
  };
}
