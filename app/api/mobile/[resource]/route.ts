import { jsonError } from "@/lib/api";
import { changelogEntries } from "@/lib/changelog";
import { DomainError } from "@/lib/errors";
import type { MobileToday } from "@/lib/mobile-types";
import { visibility } from "@/lib/moderation";
import { getPrisma } from "@/lib/prisma";
import {
  listRecurringTasks,
  scheduleRecurringTasks,
} from "@/lib/recurring-tasks";
import { getRequestMembership } from "@/lib/request";
import {
  isScreenTimeWeek,
  latestScreenTimeWeek,
  parseTopApps,
  rankScreenTime,
} from "@/lib/screen-time";
import {
  assertCircleMember,
  countProofsAwaitingVerdict,
  getFeedPage,
  getSocialMembers,
  socialTaskInclude,
  toSocialTask,
} from "@/lib/social-data";
import { resolveLegacyFocus } from "@/lib/social-routing";
import {
  getMemberStreaks,
  getStreakBoard,
  getStreakDetail,
  getStreaksNeedingLog,
} from "@/lib/streaks";
import { currentTaskFilter } from "@/lib/task-policy";
import {
  dateKey,
  parseDateKey,
  requireDateKey,
  shiftDateKey,
} from "@/lib/time";

async function todayData(
  circleId: string,
  userId: string,
  timeZone: string,
): Promise<MobileToday> {
  const db = getPrisma();
  const now = new Date();
  const day = dateKey(timeZone, now);
  await scheduleRecurringTasks(circleId, now, timeZone);
  const [tasks, recurring, streaks, verdicts, screenTime, mood, members] =
    await Promise.all([
      db.commitment.findMany({
        where: { userId, circleId, ...currentTaskFilter(now) },
        orderBy: { createdAt: "asc" },
        include: socialTaskInclude,
      }),
      listRecurringTasks(userId, circleId),
      getStreaksNeedingLog(circleId, userId, now),
      countProofsAwaitingVerdict(circleId, userId),
      db.screenTimeSubmission.findUnique({
        where: {
          userId_circleId_weekStart: {
            userId,
            circleId,
            weekStart: requireDateKey(latestScreenTimeWeek(timeZone, now)),
          },
        },
        select: { id: true },
      }),
      db.checkInUpdate.findFirst({
        where: {
          circleId,
          userId,
          day: requireDateKey(day),
          valence: { not: null },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { valence: true },
      }),
      db.membership.count({ where: { circleId } }),
    ]);
  return {
    tasks: tasks.map(toSocialTask),
    recurring,
    streaks,
    verdicts,
    day,
    screenTimeDue: !screenTime,
    mood: mood?.valence ?? null,
    solo: members === 1,
  };
}

async function screenTimeData(
  circleId: string,
  userId: string,
  zone: string,
  rawWeek: string | null,
) {
  const latest = latestScreenTimeWeek(zone);
  const week = rawWeek && isScreenTimeWeek(rawWeek, latest) ? rawWeek : latest;
  const previous = shiftDateKey(week, -7);
  const db = getPrisma();
  const hidden = await visibility(userId, circleId);
  const [members, rows, history] = await Promise.all([
    db.membership.findMany({
      where: { circleId, userId: { notIn: hidden.users } },
      select: { user: { select: { id: true, name: true } } },
    }),
    db.screenTimeSubmission.findMany({
      where: {
        circleId,
        id: { notIn: hidden.ids("screen-time") },
        userId: { notIn: hidden.users },
        weekStart: { in: [requireDateKey(week), requireDateKey(previous)] },
      },
      include: { reading: true },
    }),
    db.screenTimeSubmission.findMany({
      where: {
        circleId,
        userId,
        weekStart: { gte: requireDateKey(shiftDateKey(latest, -77)) },
      },
      orderBy: { weekStart: "desc" },
      select: {
        weekStart: true,
        reading: { select: { dailyAverageMinutes: true } },
      },
    }),
  ]);
  const reading = (id: string, start: string) =>
    rows.find(
      (row) =>
        row.userId === id && row.weekStart.toISOString().slice(0, 10) === start,
    )?.reading;
  return {
    week,
    latest,
    history: history.map((row) => ({
      week: row.weekStart.toISOString().slice(0, 10),
      minutes: row.reading.dailyAverageMinutes,
    })),
    standings: rankScreenTime(
      members.map(({ user }) => {
        const current = reading(user.id, week);
        return {
          userId: user.id,
          name: user.name,
          dailyAverageMinutes: current?.dailyAverageMinutes ?? null,
          previousDailyAverageMinutes:
            reading(user.id, previous)?.dailyAverageMinutes ?? null,
          mediaId: current?.mediaId ?? null,
          topApps: parseTopApps(current?.topApps),
        };
      }),
    ),
  };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ resource: string }> },
) {
  try {
    const auth = await getRequestMembership(request.headers);
    if (!auth) throw new DomainError("Sign in to a circle first.", 401);
    const { circleId, circle } = auth.membership;
    const userId = auth.session.user.id;
    const query = new URL(request.url).searchParams;
    const id = query.get("id") ?? "";
    if (id.length > 100) throw new DomainError("Invalid identifier.");
    const day = query.get("day");
    const today = dateKey(circle.timeZone);
    const selectedDay = day && parseDateKey(day) && day <= today ? day : today;
    const json = (data: unknown) =>
      Response.json(data, {
        headers: { "Cache-Control": "private, no-store" },
      });
    switch ((await context.params).resource) {
      case "today":
        return json(await todayData(circleId, userId, circle.timeZone));
      case "task": {
        const hidden = await visibility(userId, circleId);
        const task = await getPrisma().commitment.findFirst({
          where: { id, circleId, userId: { notIn: hidden.users } },
          include: {
            ...socialTaskInclude,
            proofs: {
              ...socialTaskInclude.proofs,
              where: { replacedById: null, id: { notIn: hidden.ids("proof") } },
            },
          },
        });
        if (!task) break;
        return json({ task: toSocialTask(task), mine: task.userId === userId });
      }
      case "members":
        return json(await getSocialMembers(circleId, selectedDay, userId));
      case "history": {
        const hidden = await visibility(userId, circleId);
        return json({
          day: selectedDay,
          members: await getSocialMembers(circleId, selectedDay, userId),
          updates: await getPrisma().checkInUpdate.findMany({
            where: {
              circleId,
              day: requireDateKey(selectedDay),
              userId: { notIn: hidden.users },
              id: { notIn: hidden.ids("check-in") },
            },
            select: {
              id: true,
              userId: true,
              journal: true,
              blocker: true,
              signal: true,
              valence: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
            take: 200,
          }),
        });
      }
      case "activity":
        return json(
          await getPrisma().activityEvent.findMany({
            where: {
              circleId,
              actorId: { notIn: (await visibility(userId, circleId)).users },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
            select: {
              id: true,
              summary: true,
              createdAt: true,
              actor: { select: { name: true } },
            },
          }),
        );
      case "legacy-focus":
        return json({ path: await resolveLegacyFocus(circleId, id) });
      case "streaks":
        return json(await getStreakBoard(circleId, userId));
      case "member-streaks":
        await assertCircleMember(id, circleId);
        return json(await getMemberStreaks(circleId, id, userId));
      case "streak": {
        const result = await getStreakDetail(circleId, id, userId);
        if (result) return json(result);
        break;
      }
      case "screen-time":
        return json(
          await screenTimeData(
            circleId,
            userId,
            circle.timeZone,
            query.get("week"),
          ),
        );
      case "changelog":
        return json(changelogEntries);
      case "post": {
        const kind = query.get("kind");
        if (
          !id ||
          !["proof", "check-in", "streak", "screen-time"].includes(kind ?? "")
        )
          break;
        const result = await getFeedPage({
          viewerId: userId,
          circleId,
          proofIds: kind === "proof" ? [id] : [],
          checkInIds: kind === "check-in" ? [id] : [],
          streakEventIds: kind === "streak" ? [id] : [],
          screenTimeIds: kind === "screen-time" ? [id] : [],
          includeReplaced: true,
        });
        if (result.items[0]) return json(result.items[0]);
        break;
      }
    }
    throw new DomainError("Not found.", 404);
  } catch (error) {
    return jsonError(error);
  }
}
