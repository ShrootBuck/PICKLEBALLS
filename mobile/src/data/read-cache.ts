import type { RealtimeResource } from "../../../lib/realtime-resources";

export type Change = RealtimeResource | "banners" | "media";
type Entry = {
  data?: unknown;
  error?: string;
  stale: boolean;
  loading: boolean;
};
type Load = (path: string, signal: AbortSignal) => Promise<unknown>;

// Include derived data (badges, authors, standings and moderation visibility),
// not just the table that owns the read.
const dependencies: Record<string, readonly Change[]> = {
  "/api/mobile/today": [
    "tasks",
    "feed",
    "streaks",
    "screen-time",
    "circles",
    "profile",
  ],
  "/api/mobile/task": ["tasks", "feed", "comments", "profile", "circles"],
  "/api/mobile/members": ["tasks", "profile", "circles", "feed", "comments"],
  "/api/mobile/history": [
    "tasks",
    "feed",
    "comments",
    "profile",
    "activity",
    "circles",
  ],
  "/api/mobile/activity": ["activity", "profile", "circles"],
  "/api/mobile/streak": ["streaks", "profile", "circles", "comments"],
  "/api/mobile/streaks": ["streaks", "profile", "circles"],
  "/api/mobile/member-streaks": ["streaks", "profile", "circles"],
  "/api/mobile/screen-time": ["screen-time", "circles", "profile"],
  "/api/screen-time/read": ["screen-time"],
  "/api/sleep/board": ["sleep", "profile", "circles"],
  "/api/banners": ["banners"],
  "/api/superadmin/banners": ["banners"],
  "/api/admin/invite-links": ["circles"],
  "/api/moderation": ["profile", "circles", "moderation", "comments", "feed"],
  "/api/media/pending": ["media", "tasks", "feed"],
  "/api/notifications/preferences": ["preferences"],
  "/api/notifications": ["notifications", "profile", "circles"],
  "/api/likes": ["feed", "comments", "profile", "circles"],
  "/api/replies": ["comments", "feed", "profile", "circles"],
  "/api/mobile/post": [
    "feed",
    "comments",
    "tasks",
    "profile",
    "circles",
    "streaks",
    "screen-time",
  ],
  "/api/feed": [
    "feed",
    "comments",
    "tasks",
    "profile",
    "circles",
    "streaks",
    "screen-time",
  ],
};

export function affected(path: string, changes?: readonly Change[]) {
  const route = path.split("?")[0];
  if (route === "/api/mobile/changelog") return false;
  if (!changes) return true;
  const needs = dependencies[route];
  if (needs) return needs.some((name) => changes.includes(name));
  if (route.startsWith("/api/media/")) return changes.includes("media");
  return changes.length > 0;
}

// A cache belongs to exactly one viewer and circle. Never let a late read,
// optimistic rollback or retry follow a user into their next session.
export class ReadCache {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private visible = new Map<string, number>();
  private running = new Map<
    string,
    { controller: AbortController; done: Promise<void> }
  >();
  private retries = new Map<string, ReturnType<typeof setTimeout>>();
  private paused = false;

  constructor(private readonly read: Load) {}

  get = (path: string) => this.entries.get(path);
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private notify() {
    for (const listener of this.listeners) listener();
  }

  // Visibility is reference-counted. Today and the tab badge, for example,
  // share both the current value and its one in-flight request.
  watch(paths: string[]) {
    for (const path of paths) {
      this.visible.set(path, (this.visible.get(path) ?? 0) + 1);
      const entry = this.entries.get(path);
      if (!entry || entry.stale || entry.error) void this.load(path);
    }
    return () => {
      for (const path of paths) {
        const count = this.visible.get(path) ?? 0;
        if (count > 1) this.visible.set(path, count - 1);
        else {
          this.visible.delete(path);
          this.cancelRetry(path);
        }
      }
      // Bound historical pagination and detail snapshots on long sessions.
      if (this.entries.size > 128) {
        for (const key of this.entries.keys()) {
          if (!this.visible.has(key) && !this.running.has(key))
            this.entries.delete(key);
          if (this.entries.size <= 96) break;
        }
      }
    };
  }

  private cancelRetry(path: string) {
    clearTimeout(this.retries.get(path));
    this.retries.delete(path);
  }

  private load(path: string, attempt = 0): Promise<void> {
    if (this.paused || !this.visible.has(path)) return Promise.resolve();
    const running = this.running.get(path);
    if (running) return running.done;
    this.cancelRetry(path);
    const controller = new AbortController();
    const { signal } = controller;
    const pending = { ...this.get(path), loading: true, stale: false };
    this.entries.set(path, pending);
    const done = Promise.resolve().then(async () => {
      if (signal.aborted) return;
      const timer = setTimeout(() => controller.abort(), 15_000);
      let result: Entry;
      try {
        const data = await this.read(path, signal);
        result = { data, loading: false, stale: false };
      } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        const denied = status === 401 || status === 403 || status === 404;
        result = {
          data:
            denied || path.startsWith("/api/sleep/board")
              ? undefined
              : pending.data,
          error: signal.aborted
            ? "The request timed out."
            : error instanceof Error
              ? error.message
              : "Couldn't load this screen.",
          loading: false,
          stale: false,
        };
        if (
          (!status || status >= 500) &&
          attempt < 2 &&
          this.visible.has(path) &&
          this.running.get(path)?.controller === controller
        ) {
          this.retries.set(
            path,
            setTimeout(
              () => void this.load(path, attempt + 1),
              1000 * 3 ** attempt,
            ),
          );
        }
      } finally {
        clearTimeout(timer);
      }
      if (this.running.get(path)?.controller !== controller) return;
      this.running.delete(path);
      // Publish each sequential result, even if another change arrived while
      // reading. A busy circle must not starve a slow phone of its first load.
      // Optimistic edits abort the in-flight request above, so they still win.
      if (this.get(path)?.stale) {
        this.entries.set(path, { ...result, stale: true });
        if (this.visible.has(path)) void this.load(path);
      } else this.entries.set(path, result);
      this.notify();
    });
    this.running.set(path, { controller, done });
    this.notify();
    return done;
  }

  private abort(path: string) {
    const task = this.running.get(path);
    this.running.delete(path);
    task?.controller.abort();
    this.cancelRetry(path);
  }

  pause() {
    this.paused = true;
    for (const path of this.retries.keys()) this.cancelRetry(path);
    for (const path of this.running.keys()) {
      this.abort(path);
      this.entries.set(path, {
        ...this.get(path),
        loading: false,
        stale: true,
      });
    }
    this.notify();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    for (const path of this.visible.keys()) {
      const entry = this.get(path);
      if (!entry || entry.stale || entry.error) void this.load(path);
    }
  }

  clear() {
    this.pause();
    this.entries.clear();
    this.notify();
  }

  private recheck(matches: (path: string) => boolean) {
    const jobs: Promise<void>[] = [];
    for (const [path, entry] of this.entries) {
      if (!matches(path)) continue;
      if (!entry.stale) this.entries.set(path, { ...entry, stale: true });
      if (this.visible.has(path) && !this.paused) jobs.push(this.load(path));
    }
    this.notify();
    return Promise.all(jobs);
  }

  invalidate = (resources?: readonly Change[]) =>
    this.recheck((path) => affected(path, resources));
  invalidatePath = (prefix: string) =>
    this.recheck((path) => path.startsWith(prefix));

  patchCache = (
    match: (path: string) => boolean,
    update: (data: unknown) => unknown,
  ) => {
    let changed = false;
    for (const [path, entry] of this.entries) {
      if (entry.data === undefined || !match(path)) continue;
      const data = update(entry.data);
      if (data === entry.data) continue;
      this.abort(path);
      this.entries.set(path, { data, loading: false, stale: false });
      changed = true;
    }
    if (changed) this.notify();
  };
}
