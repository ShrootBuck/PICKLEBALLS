import { useIsFocused } from "expo-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AppState, Platform } from "react-native";
import type { MobileBootstrap } from "../../../lib/mobile-types";
import {
  mutationResources,
  type RealtimeResource,
} from "../../../lib/realtime-resources";
import { sleepDevice } from "../../modules/pickle-sleep";
import { apiOrigin, auth, credentials, request, savedCircle } from "./api";
import { ComposerDrafts } from "./composer-drafts";
import { reportTaskListError } from "./observe";

/**
 * One shared cache for every screen. A screen shows what it last loaded at
 * once and refreshes it in the background, so moving around never blanks the
 * page. Changes only refetch the screens that show the affected data, and
 * screens in other tabs wait until they are opened again.
 */
type Entry = {
  data?: unknown;
  error?: string;
  /** Needs a background refetch the next time a visible screen reads it. */
  stale: boolean;
  loading: boolean;
};
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let scope = "guest:";
const notify = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const put = (key: string, next: Partial<Entry>) => {
  entries.set(key, {
    stale: false,
    loading: false,
    ...entries.get(key),
    ...next,
  });
  notify();
};
/** Request paths are the cache keys, prefixed with the viewer and circle. */
const keyOf = (path: string) => scope + path;
const pathOf = (key: string) => key.slice(key.indexOf("/api/"));

/** Which realtime resources each read depends on. */
function dependsOn(path: string): RealtimeResource[] | "never" | "all" {
  const route = path.split("?")[0];
  if (route === "/api/mobile/changelog") return "never";
  if (route === "/api/banners") return "never";
  if (route === "/api/mobile/today")
    return ["tasks", "feed", "streaks", "screen-time", "circles"];
  if (route.startsWith("/api/mobile/streak") || route.includes("streaks"))
    return ["streaks", "profile"];
  if (route === "/api/feed" || route === "/api/mobile/post")
    return ["feed", "comments", "tasks"];
  if (route === "/api/replies") return ["comments", "feed"];
  if (route === "/api/likes") return ["feed", "comments"];
  if (route === "/api/notifications/preferences") return ["preferences"];
  if (route === "/api/notifications") return ["notifications"];
  if (route === "/api/mobile/members")
    return ["tasks", "profile", "circles", "feed"];
  if (route === "/api/mobile/history")
    return ["tasks", "feed", "activity", "circles"];
  if (route === "/api/mobile/activity") return ["activity", "tasks", "feed"];
  if (route.includes("screen-time")) return ["screen-time"];
  if (route === "/api/sleep/board") return ["sleep", "profile", "circles"];
  if (route === "/api/media/pending") return ["tasks", "feed"];
  if (route.startsWith("/api/media/")) return "never";
  if (route.startsWith("/api/admin")) return ["circles"];
  return "all";
}

/**
 * Marks matching reads stale. Visible screens refetch them right away; other
 * screens keep showing their copy and refetch when they come back into view.
 * No resources means everything.
 */
export function invalidate(resources?: RealtimeResource[] | "banners") {
  let changed = false;
  for (const [key, entry] of entries) {
    const path = pathOf(key);
    const needs = dependsOn(path);
    const hit =
      resources === "banners"
        ? path.startsWith("/api/banners")
        : !resources
          ? needs !== "never"
          : needs === "all" ||
            (needs !== "never" &&
              needs.some((resource) => resources.includes(resource)));
    if (hit && !entry.stale) {
      entries.set(key, { ...entry, stale: true });
      changed = true;
    }
  }
  if (changed) notify();
}

/** Marks reads whose path starts with `prefix` stale, for polling one thing. */
export function invalidatePath(prefix: string) {
  let changed = false;
  for (const [key, entry] of entries)
    if (pathOf(key).startsWith(prefix) && !entry.stale) {
      entries.set(key, { ...entry, stale: true });
      changed = true;
    }
  if (changed) notify();
}

/** Edits cached copies in place, for instant feedback before the server answers. */
export function patchCache(
  match: (path: string) => boolean,
  update: (data: unknown) => unknown,
) {
  let changed = false;
  for (const [key, entry] of entries) {
    if (!key.startsWith(scope) || entry.data === undefined) continue;
    if (!match(pathOf(key))) continue;
    const data = update(entry.data);
    if (data !== entry.data) {
      entries.set(key, { ...entry, data });
      changed = true;
    }
  }
  if (changed) notify();
}

const inFlight = new Map<string, Promise<void>>();
function load(path: string, circle: string | undefined) {
  const key = keyOf(path);
  const running = inFlight.get(key);
  if (running) return running;
  put(key, { loading: true, stale: false });
  const task = request<unknown>(path, { circle }).then(
    (data) => put(key, { data, error: undefined, loading: false }),
    (e) => {
      if (path === "/api/mobile/today") reportTaskListError();
      put(key, {
        loading: false,
        // A failed recheck may mean the viewer has lost access to the log.
        ...(path.startsWith("/api/sleep/board") ? { data: undefined } : {}),
        error: e instanceof Error ? e.message : "Couldn't load this screen.",
      });
    },
  );
  const tracked = task.finally(() => inFlight.delete(key));
  inFlight.set(key, tracked);
  return tracked;
}

function useAppState() {
  const [boot, setBoot] = useState<MobileBootstrap | null>(null);
  const [error, setError] = useState("");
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
        void sleepDevice?.reconcile(next.viewer?.id ?? null).catch(() => {});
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
  const drafts = useMemo(
    () => (userId ? new ComposerDrafts() : null),
    [userId],
  );
  useEffect(() => () => drafts?.clear(), [drafts]);
  const circle = useMemo(
    () => boot?.circles.find((c) => c.id === boot.activeId) ?? null,
    [boot],
  );
  const circleId = circle?.id;
  // Cached reads belong to one viewer in one circle.
  scope = `${userId ?? "guest"}:${circleId ?? ""}:`;
  const select = useCallback(
    async (id: string) => {
      if (!userId) return;
      await request("/api/circles/active", {
        method: "POST",
        body: { circleId: id },
      });
      if (Platform.OS !== "web") await savedCircle.write(userId, id);
      await reload();
    },
    [userId, reload],
  );
  const refresh = useCallback(() => invalidate(), []);
  useEffect(() => {
    if (!userId) return;
    let disposed = false,
      active = true,
      failures = 0;
    let socket: WebSocket | undefined,
      retry: ReturnType<typeof setTimeout> | undefined,
      update: ReturnType<typeof setTimeout> | undefined;
    // Bursts of events arrive together, so collect them for a moment.
    let pending: Set<RealtimeResource> | "all" | null = null;
    const changed = (resources?: RealtimeResource[]) => {
      pending =
        !resources || pending === "all"
          ? "all"
          : new Set([...(pending ?? []), ...resources]);
      if (!update)
        update = setTimeout(() => {
          update = undefined;
          const next = pending;
          pending = null;
          invalidate(next === "all" || !next ? undefined : [...next]);
        }, 250);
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
      let opened = false;
      current.onopen = () => {
        current.send(JSON.stringify({ type: "presence", status: "online" }));
        // A reconnect may have missed events, so catch up once.
        if (failures > 0) changed();
        failures = 0;
        opened = true;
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
          if (frame.type === "refresh") changed(frame.resources);
          else if (frame.type === "media") changed(["tasks", "feed"]);
          else if (frame.type === "banners") invalidate("banners");
          else if (frame.type === "ready" && opened && frame.release) changed();
        } catch {}
      };
      current.onclose = () => {
        if (!disposed && active && socket === current) {
          failures++;
          retry = setTimeout(
            () => void connect(),
            Math.min(15000, 1000 * 2 ** Math.min(failures, 4)),
          );
        }
      };
    };
    void connect();
    const sub = AppState.addEventListener("change", (state) => {
      const was = active;
      active = state === "active";
      if (active === was) return;
      clearTimeout(retry);
      socket?.close();
      socket = undefined;
      if (active) {
        // Coming back after a while: everything may have moved on.
        invalidate();
        void reload();
        failures = 0;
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
  }, [userId, circleId, reload]);
  return useMemo(
    () => ({ boot, circle, error, reload, select, refresh, drafts }),
    [boot, circle, error, reload, select, refresh, drafts],
  );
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

/** Several cached reads at once, refetched while the screen is visible. */
export function useResources<T>(paths: (string | null)[]) {
  const { circle } = useApp();
  const focused = useIsFocused();
  const keys = paths.map((path) => (path ? keyOf(path) : null));
  const joined = keys.join("\n");
  const last = useRef<(Entry | undefined)[]>([]);
  const snapshot = useCallback(() => {
    const next = joined
      .split("\n")
      .map((key) => (key ? entries.get(key) : undefined));
    const prior = last.current;
    if (
      prior.length === next.length &&
      next.every((entry, index) => entry === prior[index])
    )
      return prior;
    last.current = next;
    return next;
  }, [joined]);
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (!focused) return;
    joined.split("\n").forEach((key, index) => {
      if (!key) return;
      const entry = current[index];
      if (!entry || (entry.stale && !entry.loading))
        void load(pathOf(key), circle?.id);
    });
  }, [focused, joined, current, circle?.id]);
  return current.map((entry) => ({
    data: entry?.data as T | undefined,
    error: entry?.error,
    /** True while a first load or a background refresh is running. */
    loading: !!entry?.loading,
  }));
}
export function useResource<T>(path: string | null) {
  return useResources<T>([path])[0];
}
/** Refetches visible reads now and resolves once they finish. */
export async function refetchVisible() {
  invalidate();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.all(inFlight.values());
}

export function useAction() {
  const { circle } = useApp();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
  const touched = useRef<RealtimeResource[] | undefined | null>(null);
  const run = async (work: () => Promise<void>, undo?: () => void) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    touched.current = null;
    try {
      await work();
    } catch (e) {
      undo?.();
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      // Refetch only what the request could have changed. The server's
      // realtime event follows, but this keeps our own change prompt.
      if (touched.current !== null)
        invalidate(touched.current ? touched.current : undefined);
      locked.current = false;
      setBusy(false);
    }
  };
  const mutate = <T,>(path: string, method: string, body?: unknown) => {
    const resources = mutationResources(path);
    if (touched.current === null) touched.current = resources;
    else if (touched.current && resources)
      touched.current = [...new Set([...touched.current, ...resources])];
    else touched.current = undefined;
    return request<T>(path, { method, body, circle: circle?.id });
  };
  return { busy, error, run, mutate };
}
