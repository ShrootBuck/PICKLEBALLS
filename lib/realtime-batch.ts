import type { RealtimeEnvelope } from "@/lib/realtime-types";

// A single verdict can touch posts, replies, notifications and activity.
// Combine refreshes only within one audience, so private resources never
// become part of a circle-wide event. Other frame types stay independent.
export function queueRealtimeEvent(
  pending: Map<string, RealtimeEnvelope>,
  envelope: RealtimeEnvelope,
) {
  const { event, scope, id } = envelope;
  if (scope === "global" || event.type !== "refresh") {
    pending.set(JSON.stringify(envelope), envelope);
    return;
  }
  const key = JSON.stringify([scope, id, event.circleId]);
  const prior = pending.get(key)?.event;
  if (prior?.type === "refresh" && !prior.resources) return;
  if (!event.resources) {
    pending.set(key, envelope);
    return;
  }
  const resources = new Set(event.resources);
  // The database labels repeat schedules and likes as feed changes.
  // Only the owner's schedule affects Today, while a like can belong to
  // a reply shown in an open discussion.
  if (resources.size === 1 && resources.has("feed"))
    resources.add(scope === "user" ? "tasks" : "comments");
  if (prior?.type === "refresh")
    for (const resource of prior.resources ?? []) resources.add(resource);
  pending.set(key, {
    scope,
    id,
    event: { ...event, resources: [...resources] },
  });
}
