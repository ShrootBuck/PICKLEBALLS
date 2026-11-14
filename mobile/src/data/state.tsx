import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";
import type { MobileBootstrap } from "../../../lib/mobile-types";
import { apiOrigin, auth, credentials, request, savedCircle } from "./api";

function useAppState() {
  const [boot, setBoot] = useState<MobileBootstrap | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  const generation = useRef(0);
  const mounted = useRef(true);
  const reload = useCallback(async () => {
    const ticket = ++generation.current;
    try {
      let next = await request<MobileBootstrap>("/api/mobile/bootstrap");
      if (next.viewer && Platform.OS !== "web") {
        const prior = await savedCircle.read(next.viewer.id);
        if (next.circles.some((c) => c.id === prior))
          next = { ...next, activeId: prior };
      }
      if (mounted.current && ticket === generation.current) {
        setBoot(next);
        setError("");
      }
    } catch (e) {
      if (mounted.current && ticket === generation.current)
        setError(e instanceof Error ? e.message : "Check your connection.");
    }
  }, []);
  const session = auth.useSession();
  const sessionId = session.data?.user.id;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);
  useEffect(() => {
    void sessionId;
    void reload();
  }, [reload, sessionId]);
  const userId = boot?.viewer?.id;
  const circle = boot?.circles.find((c) => c.id === boot.activeId) ?? null;
  const circleId = circle?.id;
  const select = useCallback(
    async (id: string) => {
      if (!userId) return;
      await request("/api/circles/active", {
        method: "POST",
        body: { circleId: id },
      });
      if (Platform.OS !== "web") await savedCircle.write(userId, id);
      await reload();
      refresh();
    },
    [userId, reload, refresh],
  );
  useEffect(() => {
    if (!userId) return;
    let disposed = false,
      active = true,
      failures = 0;
    let socket: WebSocket | undefined,
      retry: ReturnType<typeof setTimeout> | undefined,
      update: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
      if (!update)
        update = setTimeout(() => {
          update = undefined;
          refresh();
        }, 300);
    };
    const connect = async () => {
      const headers = await credentials(circleId);
      if (disposed || !active) return;
      const url = `${apiOrigin.replace(/^http/, "ws")}/api/realtime`;
      if (Platform.OS !== "web" && circleId)
        headers.Cookie = `pb_active_circle=${encodeURIComponent(circleId)}; ${headers.Cookie ?? ""}`;
      const current =
        Platform.OS === "web"
          ? new WebSocket(url)
          : new (
              WebSocket as unknown as {
                new (
                  url: string,
                  protocols: undefined,
                  options: { headers: Record<string, string> },
                ): WebSocket;
              }
            )(url, undefined, { headers });
      socket = current;
      current.onopen = () => {
        failures = 0;
        current.send(JSON.stringify({ type: "presence", status: "online" }));
        invalidate();
      };
      current.onmessage = (event) => {
        try {
          const frame = JSON.parse(String(event.data));
          if (frame.type === "reconnect") {
            current.close();
            return;
          }
          if (frame.type === "signed-out" || frame.type === "session") {
            void reload();
            return;
          }
          if (["ready", "refresh", "media", "banners"].includes(frame.type))
            invalidate();
        } catch {}
      };
      current.onclose = () => {
        if (!disposed && active && socket === current) {
          retry = setTimeout(
            () => {
              invalidate();
              void connect();
            },
            Math.min(15000, 1000 * 2 ** Math.min(failures++, 4)),
          );
        }
      };
    };
    void connect();
    const sub = AppState.addEventListener("change", (state) => {
      active = state === "active";
      clearTimeout(retry);
      socket?.close();
      socket = undefined;
      if (active) {
        void reload();
        refresh();
        void connect();
      }
    });
    return () => {
      disposed = true;
      sub.remove();
      clearTimeout(retry);
      clearTimeout(update);
      socket?.close();
    };
  }, [userId, circleId, refresh, reload]);
  return { boot, circle, error, reload, select, refresh, revision };
}
const Context = createContext<ReturnType<typeof useAppState> | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value={useAppState()}>{children}</Context.Provider>;
}
export function useApp() {
  const app = useContext(Context);
  if (!app) throw new Error("Missing app provider");
  return app;
}
export function useResource<T>(path: string | null) {
  const { circle, boot, revision } = useApp();
  const identity = `${boot?.viewer?.id ?? "guest"}:${circle?.id ?? ""}:${path}`;
  const [state, setState] = useState<{
    identity: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!path) return;
    void revision;
    const controller = new AbortController();
    request<T>(path, { circle: circle?.id, signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setState({ identity, data });
      },
      (e) => {
        if (!controller.signal.aborted)
          setState((s) => ({
            identity,
            data: s?.identity === identity ? s.data : undefined,
            error:
              e instanceof Error ? e.message : "Couldn't load this screen.",
          }));
      },
    );
    return () => controller.abort();
  }, [path, circle?.id, identity, revision]);
  return state?.identity === identity
    ? state
    : ({} as { data?: T; error?: string });
}
export function useAction() {
  const { circle, refresh } = useApp();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
  const run = async (work: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const mutate = <T,>(path: string, method: string, body?: unknown) =>
    request<T>(path, { method, body, circle: circle?.id });
  return { busy, error, run, mutate };
}
