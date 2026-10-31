// Keep a useful response for an old tab with an unsent native-support draft.
// Existing clients retain their draft when this request fails.
export function supportMoved() {
  return Response.json(
    {
      error:
        "In-app support has been removed. Copy your draft if you want to keep it.",
    },
    { status: 410, headers: { "cache-control": "private, no-store" } },
  );
}
