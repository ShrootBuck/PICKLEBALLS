import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteMemberButton } from "@/components/admin/delete-member-button";
import { EditMemberNameButton } from "@/components/admin/edit-member-name-button";
import { GroupInvitePanel } from "@/components/admin/group-invite-panel";
import { InvitePanel } from "@/components/admin/invite-panel";
import { CircleSettings } from "@/components/circles/circle-settings";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { groupInviteView } from "@/lib/group-invites";
import { getPrisma } from "@/lib/prisma";
import { requirePageMembership } from "@/lib/request";
import { formatMemberJoined } from "@/lib/time";

export const metadata: Metadata = { title: "Owner tools" };

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const { membership } = await requirePageMembership();
  if (membership.role !== "OWNER") notFound();
  const members = await getPrisma().membership.findMany({
    where: { circleId: membership.circleId },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { name: true } } },
  });
  const welcome = (await searchParams).welcome === "1";
  const links = await getPrisma().circleInviteLink.findMany({
    where: {
      circleId: membership.circleId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
  const headerStore = await headers();
  const origin =
    process.env.NEXT_PUBLIC_APP_URL ??
    `http://${headerStore.get("host") ?? "localhost:3000"}`;
  const inviteLinks = await Promise.all(
    links.map((link) =>
      groupInviteView(link, origin, membership.circle.timeZone),
    ),
  );
  return (
    <>
      <PageHeader
        title={welcome ? `${membership.circle.name} is ready` : "Owner tools"}
      />
      {welcome ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            Next, share a link with your friends. Then add your first task.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              render={<Link href="/" />}
              nativeButton={false}
              variant="outline"
            >
              Go to my circle
            </Button>
          </div>
        </div>
      ) : null}
      <CircleSettings circle={membership.circle} owner />
      <GroupInvitePanel
        key={membership.circleId}
        circleId={membership.circleId}
        initial={inviteLinks}
      />
      <Collapsible className="flex min-w-0 flex-col items-start gap-2">
        <CollapsibleTrigger
          render={<Button variant="ghost" size="sm" className="-ml-2" />}
        >
          Invite just one person instead
          <ChevronDown
            data-icon="inline-end"
            className="transition-transform in-data-[panel-open]:rotate-180"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="w-full">
          <InvitePanel />
        </CollapsibleContent>
      </Collapsible>
      <Card>
        <CardHeader>
          <CardTitle>
            Members{" "}
            <Badge variant="secondary" className="ml-1 tabular-nums">
              {members.length}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul aria-label="Circle members" className="divide-y divide-border">
            {members.map((member) => (
              <li
                key={`${member.userId}-${member.circleId}`}
                className="flex min-w-0 flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 font-medium">{member.user.name}</p>
                    <Badge
                      variant={
                        member.role === "OWNER" ? "default" : "secondary"
                      }
                    >
                      {member.role === "OWNER" ? "Owner" : "Member"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Joined{" "}
                    <time dateTime={member.createdAt.toISOString()}>
                      {formatMemberJoined(
                        member.createdAt,
                        membership.circle.timeZone,
                      )}
                    </time>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <EditMemberNameButton
                    userId={member.userId}
                    name={member.user.name}
                    circleId={membership.circleId}
                  />
                  {member.role !== "OWNER" && (
                    <DeleteMemberButton
                      userId={member.userId}
                      name={member.user.name}
                      circleId={membership.circleId}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
