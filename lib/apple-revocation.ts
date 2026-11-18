import "server-only";
import { symmetricDecrypt } from "better-auth/crypto";
import { DomainError } from "@/lib/errors";

export async function revokeAppleAccess(account: {
  refreshToken?: string | null;
  accessToken?: string | null;
}) {
  const stored = account.refreshToken || account.accessToken;
  const clientId = process.env.APPLE_CLIENT_ID;
  const secret = process.env.APPLE_CLIENT_SECRET;
  const failure = "Could not disconnect from Apple. Please try again later.";
  if (!stored || !clientId || !secret) throw new DomainError(failure, 503);

  const { auth } = await import("@/lib/auth");
  const token = await symmetricDecrypt({
    key: (await auth.$context).secretConfig,
    data: stored,
  });
  const response = await fetch("https://appleid.apple.com/auth/revoke", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: secret,
      token,
      token_type_hint: account.refreshToken ? "refresh_token" : "access_token",
    }),
  }).catch(() => null);
  if (!response?.ok) throw new DomainError(failure, 503);
}
