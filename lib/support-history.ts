import type { SupportThread } from "@/lib/support-types";

export function reconcileSupportHistory(
  previous: SupportThread | null,
  incoming: SupportThread,
): SupportThread {
  if (!previous) return incoming;
  if (previous.sequence > incoming.sequence) return previous;
  const messages = new Map(
    previous.messages.map((message) => [message.id, message]),
  );
  // After a long absence, the newest page may no longer overlap our history.
  // Start from that page so "Load earlier" fills the gap, rather than leaving
  // an invisible hole between the old and new messages.
  if (!incoming.messages.some((message) => messages.has(message.id)))
    return incoming;
  for (const message of incoming.messages) messages.set(message.id, message);
  return {
    ...incoming,
    messages: [...messages.values()].sort((a, b) => a.sequence - b.sequence),
    hasEarlier: previous.hasEarlier && incoming.hasEarlier,
  };
}
