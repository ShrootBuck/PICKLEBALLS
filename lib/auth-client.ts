import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_APP_URL ?? undefined,
  sessionOptions: {
    // Renew even when a tab stays open without navigation or focus changes.
    // Better Auth writes only when the server's daily updateAge is reached.
    refetchInterval: 60 * 60,
    refetchOnWindowFocus: true,
    refetchWhenOffline: false,
  },
});
