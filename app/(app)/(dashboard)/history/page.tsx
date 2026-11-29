import { ChevronRight, Circle, History, List } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { HistoryNav } from "@/components/history/history-nav";
import { PageHeader } from "@/components/layout/page-header";
import { MentionText } from "@/components/mentions/mention-text";
import { ImpactList, MoodBadge } from "@/components/mood/mood-display";
import { TaskProofButton } from "@/components/social/task-list";
import { ProofCard } from "@/components/squad/proof-card";
import {
  taskStatusLabel,
  taskStatusVariant,
  toProofCard,
} from "@/components/squad/proof-helpers";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { likeInclude } from "@/lib/like-summary";
import { visibility } from "@/lib/moderation";
import { formatFeelings, moodStyle } from "@/lib/mood";
import { postHref, squadHref } from "@/lib/navigation";
import { getPrisma } from "@/lib/prisma";
import { requirePageMembership } from "@/lib/request";
import { toSocialTask } from "@/lib/social-data";
import { requiredApprovalsForCircle } from "@/lib/task-policy";
import {
  dateKey,
  formatDayLong,
  formatHistoryTime,
  parseDateKey,
  requireDateKey,
} from "@/lib/time";

export const metadata: Metadata = { title: "History" };

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string }>;
}) {
  const { session, membership } = await requirePageMembership();
  const todayKey = dateKey(membership.circle.timeZone);
  const params = await searchParams;
  const rawDay = params.day ?? todayKey;
  // Clamp to real past days. Garbage or future input falls back to today.
  const dayKey = parseDateKey(rawDay) && rawDay <= todayKey ? rawDay : todayKey;
  const day = requireDateKey(dayKey);

  const hidden = await visibility(session.user.id, membership.circleId);
  const replyWhere = {
    authorId: { notIn: hidden.users },
    id: { notIn: hidden.ids("reply") },
  };
  const [members, tasks, updates, checkIns] = await Promise.all([
    getPrisma().membership.findMany({
      where: { userId: { notIn: hidden.users }, circleId: membership.circleId },
      orderBy: { createdAt: "asc" },
      include: {
        user: { select: { id: true, name: true, image: true, initials: true } },
      },
    }),
    getPrisma().commitment.findMany({
      where: {
        userId: { notIn: hidden.users },
        circleId: membership.circleId,
        day,
      },
      orderBy: { dueAt: "asc" },
      take: 100,
      include: {
        user: { select: { id: true, name: true, image: true, initials: true } },
        proofs: {
          where: { replacedById: null, id: { notIn: hidden.ids("proof") } },
          orderBy: { submittedAt: "desc" },
          take: 1,
          include: {
            owner: { select: { name: true } },
            commitment: {
              select: {
                title: true,
                dueAt: true,
                proofSubmittedAt: true,
                requiredApprovals: true,
                status: true,
              },
            },
            replies: {
              where: replyWhere,
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 50,
              include: {
                ...likeInclude(session.user.id),
                author: {
                  select: { id: true, name: true, image: true, initials: true },
                },
              },
            },
            reviews: {
              where: {
                id: { notIn: hidden.ids("review") },
                OR: [
                  { reviewerId: null },
                  { reviewerId: { notIn: hidden.users } },
                ],
              },
              orderBy: { createdAt: "asc" },
              include: {
                reviewer: { select: { name: true } },
                replies: {
                  where: replyWhere,
                  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                  take: 50,
                  include: {
                    ...likeInclude(session.user.id),
                    author: {
                      select: {
                        id: true,
                        name: true,
                        image: true,
                        initials: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    getPrisma().checkInUpdate.findMany({
      where: {
        id: { notIn: hidden.ids("check-in") },
        userId: { notIn: hidden.users },
        circleId: membership.circleId,
        day,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        user: { select: { id: true, name: true, image: true, initials: true } },
      },
    }),
    getPrisma().checkIn.findMany({
      where: {
        userId: { notIn: hidden.users },
        circleId: membership.circleId,
        day,
      },
      include: {
        user: { select: { id: true, name: true, image: true, initials: true } },
      },
    }),
  ]);

  const memberCount = members.length;
  const verified = tasks.filter((task) => task.status === "VERIFIED").length;
  const needed = requiredApprovalsForCircle(memberCount);

  const tasksByUser = new Map<string, typeof tasks>();
  for (const task of tasks) {
    const list = tasksByUser.get(task.userId) ?? [];
    list.push(task);
    tasksByUser.set(task.userId, list);
  }

  const updatesByUser = new Map<string, typeof updates>();
  for (const update of updates) {
    const list = updatesByUser.get(update.userId) ?? [];
    list.push(update);
    updatesByUser.set(update.userId, list);
  }

  const checkInByUser = new Map<string, (typeof checkIns)[number]>();
  for (const checkIn of checkIns) {
    checkInByUser.set(checkIn.userId, checkIn);
  }

  const userById = new Map<
    string,
    { id: string; name: string; image: string | null; initials: string }
  >();
  for (const member of members) {
    userById.set(member.user.id, member.user);
  }
  for (const task of tasks) {
    if (!userById.has(task.user.id)) userById.set(task.user.id, task.user);
  }
  for (const update of updates) {
    if (!userById.has(update.user.id))
      userById.set(update.user.id, update.user);
  }
  for (const checkIn of checkIns) {
    if (!userById.has(checkIn.user.id))
      userById.set(checkIn.user.id, checkIn.user);
  }

  const orderedIds = [
    ...members.map((member) => member.user.id),
    ...[...userById.keys()].filter(
      (id) => !members.some((member) => member.user.id === id),
    ),
  ];
  // Only people who actually did something that day. Keeps old days clean
  // when the circle was smaller.
  const activeIds = orderedIds.filter(
    (id) =>
      tasksByUser.has(id) || updatesByUser.has(id) || checkInByUser.has(id),
  );

  return (
    <>
      <PageHeader
        title={dayKey === todayKey ? "Today so far" : formatDayLong(dayKey)}
        description={
          tasks.length === 0
            ? activeIds.length > 0
              ? "Your circle's check-ins for this day."
              : "No tasks or check-ins on this day."
            : `${verified} of ${tasks.length} tasks verified across the squad.`
        }
        actions={
          <>
            <HistoryNav day={dayKey} today={todayKey} />
            <Link
              href="/squad?view=log"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              <List data-icon="inline-start" />
              Activity log
            </Link>
          </>
        }
      >
        History
      </PageHeader>

      {activeIds.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>Quiet day</EmptyTitle>
            <EmptyDescription>
              No tasks or check-ins for this day. Choose another date.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col">
          {activeIds.map((userId) => {
            const user = userById.get(userId);
            if (!user) return null;
            const userTasks = tasksByUser.get(userId) ?? [];
            const userUpdates = updatesByUser.get(userId) ?? [];
            const fallbackCheckIn = checkInByUser.get(userId);
            // Old check-ins from before per-post history still show up once.
            const checkInItems =
              userUpdates.length > 0
                ? userUpdates
                : fallbackCheckIn
                  ? [
                      {
                        valence: null,
                        feelings: [] as string[],
                        impacts: [] as string[],
                        prompt: null,
                        journal: null,
                        id: fallbackCheckIn.id,
                        signal: fallbackCheckIn.signal,
                        blocker: fallbackCheckIn.blocker,
                        createdAt: fallbackCheckIn.updatedAt,
                      },
                    ]
                  : [];
            const userVerified = userTasks.filter(
              (task) => task.status === "VERIFIED",
            ).length;
            return (
              <section
                key={user.id}
                className="flex flex-col gap-4 border-b py-5 first:pt-0"
                aria-label={`${user.name} on this day`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar className="size-10">
                    <AvatarImage
                      userId={user.id}
                      src={user.image ?? undefined}
                      alt=""
                    />
                    <AvatarFallback>{user.initials}</AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <h2 className="truncate text-[15px] font-semibold tracking-tight">
                      {user.name}
                      {user.id === session.user.id ? " (you)" : ""}
                    </h2>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {userTasks.length === 0
                        ? "No tasks"
                        : `${userVerified}/${userTasks.length} verified`}
                      {checkInItems.length > 0
                        ? ` · ${checkInItems.length} ${checkInItems.length === 1 ? "check-in" : "check-ins"}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col gap-3">
                  {userTasks.map((task) => {
                    const proof = task.proofs[0] ?? null;
                    if (proof) {
                      // The proof card already carries the title and status.
                      return (
                        <div
                          key={task.id}
                          className="flex flex-col items-start gap-2"
                        >
                          <div className="w-full">
                            <ProofCard
                              timeZone={membership.circle.timeZone}
                              proof={toProofCard(
                                proof,
                                session.user.id,
                                needed,
                              )}
                              viewerId={session.user.id}
                              mode="history"
                            />
                          </div>
                          {userId === session.user.id && (
                            <TaskProofButton task={toSocialTask(task)} />
                          )}
                        </div>
                      );
                    }
                    return (
                      <div key={task.id} className="flex items-center gap-3">
                        <Circle
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="truncate text-sm">{task.title}</span>
                        <Badge
                          variant={taskStatusVariant(task.status)}
                          className="ml-auto shrink-0"
                        >
                          {task.status === "OPEN"
                            ? "No proof"
                            : taskStatusLabel(task.status)}
                        </Badge>
                      </div>
                    );
                  })}
                  {checkInItems.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-xs font-medium text-muted-foreground">
                        Check-ins
                      </p>
                      {checkInItems.map((item) => {
                        const valence = item.valence;
                        return (
                          <div
                            key={item.id}
                            className="flex flex-col gap-1.5 rounded-lg bg-muted/50 px-3 py-2.5"
                            style={
                              valence == null ? undefined : moodStyle(valence)
                            }
                          >
                            <div className="flex items-center gap-2">
                              {valence != null && (
                                <MoodBadge valence={valence} />
                              )}
                              <span className="ml-auto text-[11px] text-muted-foreground tabular-nums">
                                {formatHistoryTime(
                                  item.createdAt,
                                  membership.circle.timeZone,
                                )}
                              </span>
                            </div>
                            {!!item.feelings.length && (
                              <p className="text-sm text-muted-foreground">
                                {formatFeelings(item.feelings)}
                              </p>
                            )}
                            <ImpactList ids={item.impacts} />
                            {item.journal && item.prompt && (
                              <p className="text-xs font-semibold text-muted-foreground">
                                {item.prompt}
                              </p>
                            )}
                            {item.journal || item.blocker ? (
                              <p className="whitespace-pre-wrap break-words text-sm leading-snug text-pretty">
                                <MentionText>
                                  {item.journal ?? item.blocker ?? ""}
                                </MentionText>
                              </p>
                            ) : null}
                            <Link
                              className="-mb-1 inline-flex min-h-9 w-fit items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                              href={
                                userUpdates.length
                                  ? postHref(
                                      membership.circleId,
                                      "check-in",
                                      item.id,
                                    )
                                  : squadHref(membership.circleId, item.id)
                              }
                            >
                              View discussion
                              <ChevronRight className="size-3.5" />
                            </Link>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
