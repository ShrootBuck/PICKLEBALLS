import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CirclesAccount } from "@/components/circles/circles-account";
import { CirclesManager } from "@/components/circles/circles-manager";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { appleSignInEnabled, auth, googleSignInEnabled } from "@/lib/auth";
import { parseActiveCircleId } from "@/lib/circle-cookie";
import { getPrisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Circles" };

export default async function CirclesPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string; account?: string; error?: string }>;
}) {
  const headerStore = await headers();
  const session = await auth.api.getSession({ headers: headerStore });
  if (!session) redirect("/sign-in");
  const prisma = getPrisma();
  const memberships = await prisma.membership.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
    include: {
      circle: {
        include: {
          memberships: {
            orderBy: { createdAt: "asc" },
            select: {
              role: true,
              user: { select: { id: true, name: true, image: true } },
            },
          },
        },
      },
    },
  });
  const activeId = parseActiveCircleId(headerStore.get("cookie"));
  const activeIsMember = memberships.some((m) => m.circleId === activeId);
  const params = await searchParams;
  const accounts = await auth.api.listUserAccounts({ headers: headerStore });
  return (
    <main className="circles-page">
      <header className="circles-topbar">
        <Link
          href={memberships.length ? "/" : "/circles"}
          className="social-wordmark"
        >
          <span className="brand-symbol">p.</span>
          <span className="hidden sm:inline">Pickle Balls</span>
        </Link>
        <div className="flex items-center gap-1 sm:gap-3">
          {memberships.length > 0 && (
            <Button
              variant="ghost"
              nativeButton={false}
              render={<Link href="/" />}
            >
              <ArrowLeft data-icon="inline-start" />
              Back to app
            </Button>
          )}
          <CirclesAccount
            userId={session.user.id}
            linkedProviders={accounts.map((account) => account.providerId)}
            appleEnabled={appleSignInEnabled}
            googleEnabled={googleSignInEnabled}
            accountError={
              params.account === "error" ? (params.error ?? "oauth") : undefined
            }
          />
        </div>
      </header>
      {params.invite === "expired" ? (
        <Alert variant="destructive" className="circles-invite-alert">
          <AlertTitle>We couldn't finish joining your circle</AlertTitle>
          <AlertDescription>
            You are signed in. Reopen your invite link to try again. If it has
            expired or been revoked, ask the owner for a new link.
          </AlertDescription>
        </Alert>
      ) : null}
      <CirclesManager
        initial={memberships.map((membership) => ({
          id: membership.circle.id,
          slug: membership.circle.slug,
          name: membership.circle.name,
          timeZone: membership.circle.timeZone,
          role: membership.role,
          members: membership.circle.memberships.map((member) => ({
            ...member.user,
            role: member.role,
          })),
        }))}
        viewer={{
          id: session.user.id,
          name: session.user.name,
          image: session.user.image ?? null,
        }}
        activeId={
          activeIsMember ? activeId : (memberships[0]?.circleId ?? null)
        }
      />
    </main>
  );
}
