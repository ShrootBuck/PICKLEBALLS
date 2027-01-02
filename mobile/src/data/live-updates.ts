import type { RealtimeEvent } from "../../../lib/realtime-types";
import type { Change, ReadCache } from "./read-cache";
import type { CatchUpReason } from "./realtime-transport";

type Reason = CatchUpReason | "change" | "push" | "mutation";

// A single transaction can reach us through the circle, the viewer and the
// local HTTP response. Coalesce only until the next flush, never discard
// a later event on the assumption it came from our own device.
export function createLiveUpdates(options: {
  circleId?: string;
  cache: ReadCache;
  reload: () => Promise<void>;
  synced: (reason: Reason, elapsedMs: number, reads: number) => void;
}) {
  const resources = new Set<Change>();
  let full = false;
  let bootstrap = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = 0;
  let source: Reason = "change";

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    full = bootstrap = false;
    resources.clear();
  };
  const flush = async () => {
    const start = started;
    const reason = source;
    const changes = full ? undefined : [...resources];
    const refreshSession = bootstrap;
    cancel();
    const [reads] = await Promise.all([
      options.cache.invalidate(changes),
      refreshSession && options.reload(),
    ]);
    if (reads.length || refreshSession)
      options.synced(reason, Date.now() - start, reads.length);
  };
  const queue = (
    reason: Reason,
    changes?: readonly Change[],
    reload = false,
  ) => {
    if (changes === undefined) full = true;
    else for (const name of changes) resources.add(name);
    bootstrap ||= reload;
    if (!timer) {
      started = Date.now();
      source = reason;
      timer = setTimeout(() => void flush(), 55);
    } else if (full && reload) source = reason;
  };
  return {
    cancel,
    mutation: (changes?: readonly Change[]) => queue("mutation", changes),
    catchUp: (reason: CatchUpReason) => queue(reason, undefined, true),
    push: (circle?: string) => {
      if (!circle || circle === options.circleId)
        queue("push", [
          "notifications",
          "tasks",
          "feed",
          "comments",
          "streaks",
          "activity",
        ]);
    },
    receive(frame: RealtimeEvent) {
      switch (frame.type) {
        case "refresh": {
          const { circleId, resources } = frame;
          const elsewhere = circleId && circleId !== options.circleId;
          // A rename or invitation can change the switcher even for a circle
          // that isn't selected. Content can only affect that circle's cache.
          if (elsewhere) {
            if (!resources || resources.includes("circles"))
              queue("change", [], true);
            return;
          }
          queue(
            "change",
            resources,
            !resources ||
              resources.includes("circles") ||
              (!circleId && resources.includes("profile")),
          );
          break;
        }
        case "media":
          queue("change", ["media"]);
          break;
        case "banners":
          queue("change", ["banners"]);
          break;
        case "session":
          queue("change", undefined, true);
          break;
      }
    },
  };
}
