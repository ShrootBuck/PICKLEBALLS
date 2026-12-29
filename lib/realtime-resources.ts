import type { RealtimeEvent } from "@/lib/realtime-types";

export const realtimeResources = [
  "tasks",
  "feed",
  "comments",
  "notifications",
  "preferences",
  "profile",
  "streaks",
  "screen-time",
  "sleep",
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
  if (
    affects(event, "tasks", "circles", "profile", "bucket-list", "screen-time")
  )
    return true;
  if (pathname.startsWith("/superadmin")) return true;
  if (pathname.startsWith("/streaks")) return affects(event, "streaks");
  if (pathname === "/sleep") return affects(event, "sleep");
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
    );
  return false;
}

export function mutationResources(url: string): RealtimeResource[] | undefined {
  const path = url.split("?")[0];
  if (path.startsWith("/api/superadmin/banners")) return [];
  if (path.startsWith("/api/notifications/preferences")) return ["preferences"];
  if (path.startsWith("/api/notifications")) return ["notifications"];
  if (path.startsWith("/api/commitments") || path.startsWith("/api/proofs"))
    return ["tasks", "feed"];
  if (path.startsWith("/api/post-reviews"))
    return ["feed", "comments", "tasks"];
  if (path.startsWith("/api/replies")) return ["comments", "feed"];
  if (path.startsWith("/api/likes")) return ["feed"];
  if (path.startsWith("/api/streaks")) return ["streaks", "feed"];
  if (path.startsWith("/api/sleep/")) return ["sleep"];
  if (path.startsWith("/api/screen-time")) return ["screen-time", "feed"];
  if (path.startsWith("/api/bucket-list")) return ["bucket-list"];
  if (path.startsWith("/api/mood")) return ["feed"];
  if (path.startsWith("/api/settings")) return ["profile"];
  if (
    path.startsWith("/api/push") ||
    path.startsWith("/api/messages") ||
    path.startsWith("/api/support")
  )
    return [];
  return undefined;
}
