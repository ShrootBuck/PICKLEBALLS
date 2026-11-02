import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_APP_URL ?? undefined,
  fetchOptions: {
    onRequest(context) {
      // Better Auth 1.7 sends a bodyless renewal POST. Next exposes even an
      // empty HTTP body as a stream, so Better Call rejects it with 415.
      // Send valid JSON without changing the session or origin protections.
      if (
        context.method === "POST" &&
        new URL(context.url, "http://localhost").pathname ===
          "/api/auth/get-session" &&
        context.body == null
      ) {
        context.headers.set("content-type", "application/json");
        context.body = "{}";
      }
    },
  },
  sessionOptions: {
    // Renew even when a tab stays open without navigation or focus changes.
    // Better Auth writes only when the server's daily updateAge is reached.
    refetchInterval: 60 * 60,
    refetchOnWindowFocus: true,
    refetchWhenOffline: false,
  },
});
