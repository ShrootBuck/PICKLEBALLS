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
import { mutationResources } from "../../../lib/realtime-resources";
import { sleepDevice } from "../../modules/pickle-sleep";
import {
  auth,
  clearCredentials,
  RequestError,
  request,
  savedCircle,
} from "./api";
import { ComposerDrafts } from "./composer-drafts";
import { createLiveUpdates } from "./live-updates";
import { reportConnection, reportSync, reportTaskListError } from "./observe";
import { type Change, ReadCache } from "./read-cache";
import { startRealtime } from "./realtime-connection";

function useAppState() {
  const [boot, setBoot] = useState<MobileBootstrap | null>(null);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const mounted = useRef(true);
  const bootRequest = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    const ticket = ++generation.current;
    bootRequest.current?.abort();
    const controller = new AbortController();
    bootRequest.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      let next = await request<MobileBootstrap>("/api/mobile/bootstrap", {
        signal: controller.signal,
      });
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
        setError(
          controller.signal.aborted
            ? "Check your connection."
            : e instanceof Error
              ? e.message
              : "Check your connection.",
        );
    } finally {
      clearTimeout(timeout);
      if (bootRequest.current === controller) bootRequest.current = null;
    }
  }, []);
  const session = auth.useSession();
  const sessionId = session.data?.user.id;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      bootRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    // A confirmed switch must hide the prior account even if the next
    // bootstrap fails. A transient empty auth snapshot is not a sign-out.
    if (sessionId)
      setBoot((old) =>
        old?.viewer && old.viewer.id !== sessionId ? null : old,
      );
    clearCredentials();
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

  const select = useCallback(
    async (id: string) => {
      if (!userId) return;
      await request("/api/circles/active", {
        method: "POST",
        body: { circleId: id },
      });
      if (Platform.OS !== "web") await savedCircle.write(userId, id);
      // Membership is confirmed by the POST. A simultaneous reconnect may
      // supersede the next bootstrap, but must not lose the user's selection.
      setBoot((old) =>
        old?.viewer?.id === userId && old.circles.some((c) => c.id === id)
          ? { ...old, activeId: id }
          : old,
      );
      await reload();
    },
    [userId, reload],
  );
  const [live, setLive] = useState(false);
  const cache = useMemo(() => {
    const current = new ReadCache(async (path, signal) => {
      try {
        return await request(path, { circle: circleId, signal });
      } catch (error) {
        if (signal.aborted) throw error;
        if (path === "/api/mobile/today") reportTaskListError();
        // This can also be a removed membership. Bootstrap will select the
        // next available circle or return the viewer to sign-in.
        if (userId && error instanceof RequestError && error.status === 401)
          void reload();
        throw error;
      }
    });
    return current;
  }, [userId, circleId, reload]);
  const updates = useMemo(
    () =>
      createLiveUpdates({
        circleId,
        cache,
        reload,
        synced: reportSync,
      }),
    [circleId, cache, reload],
  );

  useEffect(() => {
    cache.resume();
    return () => {
      updates.cancel();
      cache.clear();
    };
  }, [cache, updates]);

  const forgetViewer = useCallback(() => {
    generation.current++;
    bootRequest.current?.abort();
    updates.cancel();
    cache.clear();
    clearCredentials();
    setLive(false);
    setBoot(
      (old) =>
        old && {
          ...old,
          viewer: null,
          circles: [],
          activeId: null,
          superAdmin: false,
          demo: false,
        },
    );
  }, [cache, updates]);

  useEffect(() => {
    if (!userId) {
      setLive(false);
      return;
    }
    return startRealtime({
      circleId,
      onStatus(status, elapsedMs) {
        reportConnection(status, elapsedMs);
        setLive(status === "live");
        if (status === "paused" || status === "offline") {
          updates.cancel();
          cache.pause();
        } else cache.resume();
      },
      onFrame(frame) {
        if (frame.type === "signed-out") {
          forgetViewer();
          void reload();
        } else updates.receive(frame);
      },
      onCatchUp: updates.catchUp,
    });
  }, [cache, updates, userId, circleId, reload, forgetViewer]);
  const refresh = useCallback(() => {
    void cache.invalidate();
  }, [cache]);
  return useMemo(
    () => ({
      boot,
      circle,
      error,
      reload,
      select,
      forgetViewer,
      refresh,
      drafts,
      cache,
      updates,
      live,
    }),
    [
      boot,
      circle,
      error,
      reload,
      select,
      forgetViewer,
      refresh,
      drafts,
      cache,
      updates,
      live,
    ],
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
  const { cache } = useApp();
  const focused = useIsFocused();
  const joined = paths.join("\n");
  const snapshot = useMemo(() => {
    const keys = joined
      ? joined.split("\n")
      : Array<string>(paths.length).fill("");
    let last = keys.map((path) => cache.get(path));
    return () => {
      const next = keys.map((path) => cache.get(path));
      if (next.some((entry, index) => entry !== last[index])) last = next;
      return last;
    };
  }, [cache, joined, paths.length]);
  const current = useSyncExternalStore(cache.subscribe, snapshot, snapshot);
  useEffect(() => {
    if (focused) return cache.watch(joined.split("\n").filter(Boolean));
  }, [cache, focused, joined]);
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
/** Progress fallback only while the operation and screen are active. */
export function useVisibleInterval(
  callback: () => void,
  delayMs: number | null,
) {
  const focused = useIsFocused();
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  }, [callback]);
  useEffect(() => {
    if (!focused || delayMs === null) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const change = (state: string) => {
      clearInterval(timer);
      if (state === "active")
        timer = setInterval(() => latest.current(), delayMs);
    };
    change(AppState.currentState ?? "active");
    const sub = AppState.addEventListener("change", change);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [focused, delayMs]);
}

export function useAction() {
  const { circle, updates } = useApp();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
  const touched = useRef<Change[] | undefined | null>(null);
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
      if (touched.current !== null)
        updates.mutation(touched.current ?? undefined);
      locked.current = false;
      setBusy(false);
    }
  };
  const mutate = <T,>(path: string, method: string, body?: unknown) => {
    const resources: Change[] | undefined = path.startsWith(
      "/api/superadmin/banners",
    )
      ? ["banners"]
      : path.startsWith("/api/likes") &&
          (body as { targetType?: string })?.targetType === "REPLY"
        ? ["comments", "feed"]
        : mutationResources(path);
    if (touched.current === null) touched.current = resources;
    else if (touched.current && resources)
      touched.current = [...new Set([...touched.current, ...resources])];
    else touched.current = undefined;
    return request<T>(path, { method, body, circle: circle?.id });
  };
  return { busy, error, run, mutate };
}
