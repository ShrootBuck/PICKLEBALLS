// Compatibility for old app tabs. PostHog owns unread state now.
export function GET() {
  return Response.json(
    { unread: 0, teamUnread: 0, admin: false },
    { headers: { "cache-control": "private, no-store" } },
  );
}
