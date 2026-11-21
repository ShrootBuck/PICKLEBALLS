import { ArrowUpRight, History } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CircleDestination } from "@/components/circles/circle-destination";
import { PageHeader } from "@/components/layout/page-header";
import { MentionText } from "@/components/mentions/mention-text";
import { MoodBadge } from "@/components/mood/mood-display";
import { Feed } from "@/components/social/feed";
import { SoloInviteNotice } from "@/components/social/solo-invite";
import { UserPresence } from "@/components/social/user-presence";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { memberHref } from "@/lib/navigation";
import { getPrisma } from "@/lib/prisma";
import { requirePageMembership } from "@/lib/request";
import { getFeedPage, getSocialMembers } from "@/lib/social-data";
import { resolveLegacyFocus } from "@/lib/social-routing";
import { formatReplyTime } from "@/lib/time";

export const metadata: Metadata = { title: "Squad" };
export default async function SquadPage({
  searchParams,
}: {
  searchParams: Promise<{ circle?: string; focus?: string; view?: string }>;
}) {
  const { session, membership } = await requirePageMembership();
  const params = await searchParams;
  const focus =
    typeof params.focus === "string" && params.focus.length <= 100
      ? params.focus
      : undefined;
  if (
    typeof params.circle === "string" &&
    params.circle !== membership.circleId
  ) {
    const allowed = await getPrisma().membership.findUnique({
      where: {
        userId_circleId: { userId: session.user.id, circleId: params.circle },
      },
    });
    if (!allowed) notFound();
    return <CircleDestination circleId={params.circle} focusId={focus} />;
  }
  const circleId = membership.circleId;
  if (focus) {
    const destination = await resolveLegacyFocus(circleId, focus);
    if (!destination) notFound();
    redirect(destination);
  }
  const view =
    params.view === "members" || params.view === "log" ? params.view : "review";
  const [members, memberCount, pending, events] = await Promise.all([
    view === "members"
      ? getSocialMembers(circleId, undefined, session.user.id)
      : [],
    getPrisma().membership.count({ where: { circleId } }),
    view === "review"
      ? getFeedPage({ viewerId: session.user.id, circleId, pendingOnly: true })
      : null,
    view === "log"
      ? getPrisma().activityEvent.findMany({
          where: { circleId },
          orderBy: { createdAt: "desc" },
          take: 100,
          include: { actor: { select: { name: true } } },
        })
      : [],
  ]);
  return (
    <>
      <PageHeader
        title={
          view === "members"
            ? "Members"
            : view === "log"
              ? "Activity log"
              : "Review"
        }
        description={
          view === "members"
            ? `${memberCount} ${memberCount === 1 ? "member" : "members"} in this circle. See who showed up today.`
            : view === "log"
              ? "The latest 100 things that happened in this circle."
              : "Posts waiting for your approval. Add a comment when you review."
        }
        actions={
          view === "log" ? (
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<Link href="/history" />}
            >
              <History data-icon="inline-start" />
              Daily history
            </Button>
          ) : undefined
        }
      />
      {view === "review" && pending && <Feed initial={pending} reviewOnly />}
      {view === "members" && (
        <div className="member-grid">
          {members.map((member) => {
            const verified = member.tasks.filter(
              (task) => task.status === "VERIFIED",
            ).length;
            const valence = member.valence;
            return (
              <Link
                key={member.id}
                href={memberHref(circleId, member.id, "tasks")}
                className="member-card"
              >
                <Avatar className="size-12">
                  <AvatarImage
                    userId={member.id}
                    src={member.image ?? undefined}
                    alt=""
                  />
                  <AvatarFallback>{member.initials}</AvatarFallback>
                  <UserPresence userId={member.id} />
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {member.name}
                    {member.id === session.user.id ? " (you)" : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {member.tasks.length
                      ? `${verified}/${member.tasks.length} tasks verified`
                      : "No tasks today"}
                  </p>
                  {member.note && (
                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                      <MentionText>{member.note}</MentionText>
                    </p>
                  )}
                  {member.signal &&
                    (valence == null ? (
                      <Badge className="mt-2" variant="secondary">
                        Checked in
                      </Badge>
                    ) : (
                      <MoodBadge className="mt-2" valence={valence} />
                    ))}
                </div>
                <ArrowUpRight className="mt-1 size-4 shrink-0 text-muted-foreground" />
              </Link>
            );
          })}
          <SoloInviteNotice title="It's just you in here">
            Invite friends to keep each other honest. They'll show up here once
            they join.
          </SoloInviteNotice>
        </div>
      )}
      {view === "log" && (
        <section aria-label="Activity log">
          {events.length ? (
            events.map((event) => (
              <div key={event.id} className="border-b py-4">
                <p className="text-sm leading-relaxed">
                  <strong>{event.actor.name}</strong> {event.summary}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatReplyTime(event.createdAt, membership.circle.timeZone)}
                </p>
              </div>
            ))
          ) : (
            <p className="py-8 text-sm text-muted-foreground">
              Your circle’s activity will appear here.
            </p>
          )}
        </section>
      )}
    </>
  );
}
