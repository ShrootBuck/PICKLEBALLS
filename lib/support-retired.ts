// Keep a useful response for an old tab with an unsent native-support draft.
// Existing clients retain their draft when this request fails.
export function supportMoved() {
  return Response.json(
    {
      error:
        "Support has moved to chat. Copy your draft, refresh this page, and open the chat bubble to send it.",
      url: "/help",
    },
    { status: 410, headers: { "cache-control": "private, no-store" } },
  );
}
