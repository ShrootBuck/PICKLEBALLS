import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth/auth-screen";
import { SignInButtons } from "@/components/auth/sign-in-buttons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { appleSignInEnabled, auth, googleSignInEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; invite?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect("/");
  const query = await searchParams;
  return (
    <AuthScreen>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="landing-eyebrow mb-2">Back to your people</p>
          <h2 className="text-3xl font-semibold tracking-tight">
            Sign in to your circle
          </h2>
          <p className="text-sm text-muted-foreground">
            Sign in to pick up where you left off. New here? This creates your
            account, too.
          </p>
        </div>
        {query.invite === "required" && (
          <Alert>
            <AlertTitle>New here?</AlertTitle>
            <AlertDescription>
              Accounts are free. Sign in, then start your own circle, or open a
              friend&apos;s invite link to join theirs.
            </AlertDescription>
          </Alert>
        )}
        {query.error && (
          <Alert variant="destructive">
            <AlertTitle>Sign-in didn't finish</AlertTitle>
            <AlertDescription>
              Try again when you're ready. If you already have an account, use a
              connected sign-in method.
            </AlertDescription>
          </Alert>
        )}
        <SignInButtons
          appleEnabled={appleSignInEnabled}
          googleEnabled={googleSignInEnabled}
        />
        <Link
          href="/demo"
          className="text-center text-sm font-medium underline underline-offset-4"
        >
          Explore demo circle
        </Link>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Already use a different login? Sign in with it first, then connect
          another sign-in method in Settings to keep the same account.
        </p>
        <p className="text-center text-sm text-muted-foreground">
          Starting fresh?{" "}
          <Link
            href="/sign-up"
            className="font-medium underline-offset-4 hover:underline"
          >
            Sign up and start a circle
          </Link>
        </p>
      </div>
    </AuthScreen>
  );
}
