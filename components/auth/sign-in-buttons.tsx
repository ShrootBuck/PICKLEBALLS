"use client";

import Image from "next/image";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth-client";
import type { SignInProvider } from "@/lib/sign-in-providers";
import appleButton from "@/mobile/assets/continue-with-apple.png";

export function SignInButtons({
  inviteToken,
  appleEnabled,
  googleEnabled,
}: {
  inviteToken?: string;
  appleEnabled: boolean;
  googleEnabled: boolean;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function signIn(provider: SignInProvider) {
    setPending(provider);
    setError(null);
    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: inviteToken ? "/?joined=1" : "/",
        errorCallbackURL: inviteToken
          ? `/join/${encodeURIComponent(inviteToken)}?error=oauth`
          : "/sign-in?error=oauth",
        requestSignUp: true,
        ...(inviteToken ? { additionalData: { inviteToken } } : {}),
      });
      if (result.error) {
        setError(result.error.message ?? "Sign-in failed. Please try again.");
        setPending(null);
      }
    } catch {
      setError("Could not start sign-in. Check your connection and try again.");
      setPending(null);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      {appleEnabled && (
        <Button
          size="lg"
          variant="outline"
          className="w-full bg-black hover:bg-black text-white hover:text-white"
          disabled={pending !== null}
          onClick={() => signIn("apple")}
        >
          {pending === "apple" ? (
            "Opening Apple..."
          ) : (
            <Image
              src={appleButton}
              alt="Continue with Apple"
              width={205}
              height={36}
              unoptimized
            />
          )}
        </Button>
      )}
      {googleEnabled && (
        <Button
          variant="outline"
          size="lg"
          className="google-sign-in w-full"
          disabled={pending !== null}
          onClick={() => signIn("google")}
        >
          {pending === "google" ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Image
              src="/google-g.png"
              alt=""
              width={20}
              height={20}
              unoptimized
            />
          )}
          {pending === "google" ? "Opening Google..." : "Continue with Google"}
        </Button>
      )}
      <Button
        size="lg"
        variant="outline"
        className="discord-sign-in w-full"
        disabled={pending !== null}
        onClick={() => signIn("discord")}
      >
        {pending === "discord" ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Image
            src="/discord-mark-white.svg"
            alt=""
            width={24}
            height={18}
            unoptimized
          />
        )}
        {pending === "discord"
          ? "Opening Discord..."
          : inviteToken
            ? "Join with Discord"
            : "Continue with Discord"}
      </Button>
      {error && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't start sign-in</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
