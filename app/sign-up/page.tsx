import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth/auth-screen";
import { SignInButtons } from "@/components/auth/sign-in-buttons";
import { appleSignInEnabled, auth, googleSignInEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "Start your circle" };

export default async function SignUpPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect("/");
  return (
    <AuthScreen>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="landing-eyebrow mb-2">LET'S GET YOU IN</p>
          <h2 className="text-3xl font-semibold tracking-tight">
            Start your circle.
          </h2>
          <p className="text-sm text-muted-foreground">
            A space for your plans and your people. Sign in, then create your
            first circle.
          </p>
        </div>
        <SignInButtons
          appleEnabled={appleSignInEnabled}
          googleEnabled={googleSignInEnabled}
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Free to use. Your name and photo become your profile. Have an invite?
          Open your friend's link to join their circle directly.
        </p>
        <p className="text-center text-sm text-muted-foreground">
          Already in a circle?{" "}
          <Link
            href="/sign-in"
            className="font-medium underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </AuthScreen>
  );
}
