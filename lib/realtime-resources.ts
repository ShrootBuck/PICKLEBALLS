import type { RealtimeEvent } from "@/lib/realtime-types";

export const realtimeResources = [
  "tasks",
  "feed",
  "comments",
  "work-sessions",
  "notifications",
  "preferences",
  "profile",
  "timeblock",
  "streaks",
  "screen-time",
  "circles",
  "bucket-list",
  "activity",
] as const;
export type RealtimeResource = (typeof realtimeResources)[number];

// Missing resources are a catch-up/full invalidation, including events from
// the previous release while containers overlap. Never drop those updates.
export function affects(
  event: RealtimeEvent,
  ...resources: RealtimeResource[]
) {
  return (
    event.type === "refresh" &&
    (!event.resources ||
      event.resources.some((resource) => resources.includes(resource)))
  );
}

export function refreshesRoute(pathname: string, event: RealtimeEvent) {
  if (event.type === "ready") return true;
  if (event.type !== "refresh") return false;
  if (!event.resources) return true;
  // These also supply shared navigation/task controls in DashboardShell.
  if (affects(event, "tasks", "circles", "profile", "bucket-list")) return true;
  if (pathname.startsWith("/superadmin")) return true;
  if (pathname === "/timeblock")
    return affects(event, "timeblock", "work-sessions");
  if (pathname.startsWith("/streaks")) return affects(event, "streaks");
  if (pathname === "/screen-time") return affects(event, "screen-time");
  if (
    pathname === "/" ||
    pathname === "/history" ||
    pathname === "/profile" ||
    /^\/(feed|squad|members|posts)(\/|$)/.test(pathname)
  )
    return affects(
      event,
      "feed",
      "comments",
      "activity",
      "streaks",
      "screen-time",
      "work-sessions",
    );
  return false;
}

export function mutationResources(url: string): RealtimeResource[] | undefined {
  const path = url.split("?")[0];
  if (path.startsWith("/api/superadmin/banners")) return [];
  if (path.startsWith("/api/notifications/preferences")) return ["preferences"];
  if (path.startsWith("/api/notifications")) return ["notifications"];
  if (path.startsWith("/api/work-sessions")) return ["work-sessions"];
  if (path.startsWith("/api/commitments") || path.startsWith("/api/proofs"))
    return ["tasks", "feed"];
  if (path.startsWith("/api/replies")) return ["comments", "feed"];
  if (path.startsWith("/api/likes")) return ["feed"];
  if (path.startsWith("/api/timeblocks")) return ["timeblock"];
  if (path.startsWith("/api/streaks")) return ["streaks", "feed"];
  if (path.startsWith("/api/screen-time")) return ["screen-time", "feed"];
  if (path.startsWith("/api/bucket-list")) return ["bucket-list"];
  if (path.startsWith("/api/check-in") || path.startsWith("/api/mood"))
    return ["feed"];
  if (path.startsWith("/api/settings")) return ["profile"];
  if (
    path.startsWith("/api/push") ||
    path.startsWith("/api/messages") ||
    path.startsWith("/api/support")
  )
    return [];
  return undefined;
}
