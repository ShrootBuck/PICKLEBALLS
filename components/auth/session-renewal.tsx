"use client";

import { authClient } from "@/lib/auth-client";

export function SessionRenewal() {
  // Mount the library's refresh lifecycle: initial check, focus/reconnect,
  // hourly checks and cross-tab sign-out. It POSTs when renewal is due.
  // Auth state changes do not reload the page or discard an in-progress draft.
  authClient.useSession();
  return null;
}
