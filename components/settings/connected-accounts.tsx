"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth-client";
import {
  availableProviders,
  providerNames,
  type SignInProvider,
} from "@/lib/sign-in-providers";

export function ConnectedAccounts({
  linkedProviders,
  appleEnabled,
  googleEnabled,
  callbackPath,
  error: callbackError,
}: {
  linkedProviders: string[];
  appleEnabled: boolean;
  googleEnabled: boolean;
  callbackPath: "/settings" | "/circles";
  error?: string;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const providers = availableProviders(appleEnabled, googleEnabled);
  async function connect(provider: SignInProvider) {
    setPending(provider);
    setError(null);
    try {
      const result = await authClient.linkSocial({
        provider,
        callbackURL: `${callbackPath}?account=connected${callbackPath === "/settings" ? "#account" : ""}`,
        errorCallbackURL: `${callbackPath}?account=error${callbackPath === "/settings" ? "#account" : ""}`,
      });
      if (result.error) {
        setError(
          result.error.message ?? "Could not connect this sign-in method.",
        );
        setPending(null);
      }
    } catch {
      setError(
        "Could not start the connection. Check your connection and try again.",
      );
      setPending(null);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Sign-in methods</h3>
        <p className="text-sm text-muted-foreground">
          Connect another login to use it for this account. Different emails are
          fine. Your circles and history stay together.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {providers.map((provider) => {
          const name = providerNames[provider];
          const linked = linkedProviders.includes(provider);
          return (
            <Button
              key={provider}
              variant="outline"
              disabled={linked || pending !== null}
              onClick={() => connect(provider)}
            >
              {pending === provider ? (
                <Spinner data-icon="inline-start" />
              ) : linked ? (
                <Check data-icon="inline-start" />
              ) : (
                <Link2 data-icon="inline-start" />
              )}
              {pending === provider
                ? `Opening ${name}...`
                : linked
                  ? `${name} connected`
                  : `Connect ${name}`}
            </Button>
          );
        })}
      </div>
      {(error || callbackError) && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't connect this sign-in method</AlertTitle>
          <AlertDescription>
            {error ??
              (callbackError === "account_already_linked_to_different_user"
                ? "That login belongs to another Pickle Balls account. Use a different login. Accounts can't be merged here."
                : "The connection didn't finish. Your existing sign-in still works. Try again when you're ready.")}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
