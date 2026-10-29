import "server-only";
import { createHmac } from "node:crypto";

// The caller supplies the authenticated session ID, never an ID from a query or form.
export function supportIdentityHash(userId: string | undefined) {
  const secret = process.env.POSTHOG_SUPPORT_IDENTITY_SECRET;
  if (!userId || !secret || process.env.PB_TEST_DATABASE) return null;
  return createHmac("sha256", secret).update(userId).digest("hex");
}
