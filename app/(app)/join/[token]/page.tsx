import { Link2Off } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { AuthScreen } from "@/components/auth/auth-screen";
import { SignInButtons } from "@/components/auth/sign-in-buttons";
import { JoinCircleButton } from "@/components/join/join-circle-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { appleSignInEnabled, auth, googleSignInEnabled } from "@/lib/auth";
import { findGroupInvite, groupInvitePrefix } from "@/lib/group-invites";
import { hashInviteToken } from "@/lib/invites";
import { getPrisma } from "@/lib/prisma";

export const metadata: Metadata = {
  title: "Join a circle",
  robots: { index: false, follow: false },
  // Strip the bearer token from referrers while preserving the origin for
  // same-origin API checks during client navigation into the dashboard.
  referrer: "origin",
};

export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  const { token } = await params;
  const { error } = await searchParams;
  const now = new Date();
  const reusable = token.startsWith(groupInvitePrefix);
  const invite =
    token.length >= 32 && token.length <= 200
      ? reusable
        ? await findGroupInvite(token)
        : await getPrisma().invite.findUnique({
            where: { tokenHash: hashInviteToken(token) },
            include: {
              circle: {
                select: {
                  name: true,
                  _count: { select: { memberships: true } },
                },
              },
            },
          })
      : null;
  // Membership wins over link state: reopening your invitation should still
  // open your circle after the invite expires or has been consumed.
  const already =
    invite && session
      ? await getPrisma().membership.findUnique({
          where: {
            userId_circleId: {
              userId: session.user.id,
              circleId: invite.circleId,
            },
          },
          select: { circleId: true },
        })
      : null;
  const reserved =
    invite &&
    "claimExpiresAt" in invite &&
    invite.claimExpiresAt &&
    invite.claimExpiresAt >= now;
  const unavailable =
    !invite ||
    invite.revokedAt ||
    invite.expiresAt <= now ||
    ("usedAt" in invite && invite.usedAt) ||
    reserved;
  if (!invite || (unavailable && !already)) {
    return (
      <AuthScreen>
        <div className="flex flex-col gap-4">
          <Alert variant="destructive">
            <Link2Off />
            <AlertTitle>
              {reserved
                ? "This invite is being used to sign in"
                : "This invite is no longer available"}
            </AlertTitle>
            <AlertDescription>
              {reserved
                ? "Finish the sign-in you started, or try this link again in 10 minutes."
                : "Ask the circle owner for a new link. It may have expired, been revoked, or already been used."}
            </AlertDescription>
          </Alert>
          <Button
            render={<Link href={session ? "/circles" : "/sign-in"} />}
            nativeButton={false}
            variant="outline"
          >
            {session ? "Back to circles" : "Back to sign in"}
          </Button>
        </div>
      </AuthScreen>
    );
  }
  const memberCount = invite.circle._count.memberships;
  return (
    <AuthScreen>
      <div className="flex flex-col gap-5">
        <Badge variant="secondary" className="w-fit">
          {reusable ? "You're invited" : "Personal invite"}
        </Badge>
        <div className="flex flex-col gap-2">
          <h2 className="text-2xl font-semibold">
            {already ? "You're already in" : "Join"} {invite.circle.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {memberCount} {memberCount === 1 ? "person" : "people"} here. Plan
            your day, share progress, and review posts with your circle.
          </p>
          <p className="text-sm text-muted-foreground">
            {session
              ? `Signed in as ${session.user.name}.`
              : "Sign in to create your account or return to it. You'll land straight in this circle."}
          </p>
          {!session ? (
            <p className="text-xs text-muted-foreground">
              {!reusable && "label" in invite && invite.label
                ? `You'll appear as ${invite.label}.`
                : "Your name and photo become your profile."}
            </p>
          ) : null}
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Sign-in didn't finish</AlertTitle>
            <AlertDescription>
              Your invite is still here. Try again when you're ready.
            </AlertDescription>
          </Alert>
        ) : null}
        {session ? (
          <JoinCircleButton token={token} alreadyMember={Boolean(already)} />
        ) : (
          <SignInButtons
            inviteToken={token}
            appleEnabled={appleSignInEnabled}
            googleEnabled={googleSignInEnabled}
          />
        )}
        <p className="text-xs text-muted-foreground">
          Free to join. No extra setup required.
        </p>
      </div>
    </AuthScreen>
  );
}
