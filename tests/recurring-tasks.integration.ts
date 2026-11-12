import { afterAll, beforeAll, expect, mock, test } from "bun:test";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Disposable Postgres required.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { createCircle, removeCircleMember } = await import("@/lib/circles");
const { reconcileMissedTasks } = await import("@/lib/tasks");
const {
  createRecurringTask,
  deleteRecurringTask,
  scheduleRecurringTasks,
  updateRecurringTask,
} = await import("@/lib/recurring-tasks");
const db = getPrisma();
const owner = "repeat-owner",
  peer = "repeat-peer";
let west = "",
  east = "";
const monWedFri = [1, 3, 5];
// 2026-11-09 is a Monday. Los Angeles is UTC-8 that week.
const mondayMorning = new Date("2026-11-09T17:00:00Z");
const tuesday = new Date("2026-11-10T17:00:00Z");
const wednesday = new Date("2026-11-11T17:00:00Z");

beforeAll(async () => {
  await db.user.createMany({
    data: [owner, peer].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  west = (await createCircle(owner, "Repeat west", "America/Los_Angeles"))
    .circle.id;
  east = (await createCircle(owner, "Repeat east", "Asia/Kathmandu")).circle.id;
  await db.membership.createMany({
    data: [west, east].map((circleId) => ({ circleId, userId: peer })),
  });
});
afterAll(async () => {
  await db.circle.deleteMany({ where: { id: { in: [west, east] } } });
  await db.user.deleteMany({ where: { id: { in: [owner, peer] } } });
  await db.$disconnect();
});

const tasksFor = (recurringTaskId: string) =>
  db.commitment.findMany({
    where: { recurringTaskId },
    orderBy: { day: "asc" },
  });

test("a repeat adds one ordinary task on each scheduled day", async () => {
  const { repeat, startedToday } = await createRecurringTask(
    owner,
    west,
    { title: "Workout", weekdays: monWedFri, circleId: west },
    mondayMorning,
  );
  expect(startedToday).toBe(true);
  const [monday] = await tasksFor(repeat.id);
  // The task belongs to the circle's whole calendar day.
  expect(monday).toMatchObject({
    userId: owner,
    circleId: west,
    title: "Workout",
    status: "OPEN",
    requiredApprovals: 1,
  });
  expect(monday.day.toISOString().slice(0, 10)).toBe("2026-11-09");
  expect(monday.createdAt.toISOString()).toBe("2026-11-09T08:00:00.000Z");
  expect(monday.dueAt.toISOString()).toBe("2026-11-10T08:00:00.000Z");

  // Looking again the same day, even concurrently, never duplicates it.
  await Promise.all([
    scheduleRecurringTasks(west, mondayMorning),
    scheduleRecurringTasks(west, mondayMorning),
  ]);
  expect(await tasksFor(repeat.id)).toHaveLength(1);

  // Tuesday is an off day. Wednesday brings the next one.
  expect(await scheduleRecurringTasks(west, tuesday)).toBe(0);
  const [first, second] = await Promise.all([
    scheduleRecurringTasks(west, wednesday),
    scheduleRecurringTasks(west, wednesday),
  ]);
  expect(first + second).toBe(1);
  const days = (await tasksFor(repeat.id)).map((task) =>
    task.day.toISOString().slice(0, 10),
  );
  expect(days).toEqual(["2026-11-09", "2026-11-11"]);
  expect(
    await db.activityEvent.count({
      where: { circleId: west, kind: "TASK_CREATED", actorId: owner },
    }),
  ).toBe(2);
  await deleteRecurringTask(repeat.id, owner, west);
});

test("skipped days are never backfilled and today can be left out", async () => {
  const { repeat, startedToday } = await createRecurringTask(
    owner,
    west,
    { title: "Stretch", weekdays: [1, 2, 3, 4, 5], startToday: false },
    mondayMorning,
  );
  expect(startedToday).toBe(false);
  expect(await scheduleRecurringTasks(west, mondayMorning)).toBe(0);
  // Nobody opened the app and no job ran until Wednesday.
  expect(await scheduleRecurringTasks(west, wednesday)).toBe(1);
  expect(
    (await tasksFor(repeat.id)).map((task) =>
      task.day.toISOString().slice(0, 10),
    ),
  ).toEqual(["2026-11-11"]);
  await deleteRecurringTask(repeat.id, owner, west);
});

test("each circle schedules by its own calendar", async () => {
  // Sunday evening in Los Angeles is already Monday in Kathmandu.
  const now = new Date("2026-11-09T02:00:00Z");
  const input = { title: "Read", weekdays: [1] };
  const here = await createRecurringTask(owner, west, input, now);
  const there = await createRecurringTask(owner, east, input, now);
  expect(here.startedToday).toBe(false);
  expect(there.startedToday).toBe(true);
  const [task] = await tasksFor(there.repeat.id);
  expect(task.createdAt.toISOString()).toBe("2026-11-08T18:15:00.000Z");
  await deleteRecurringTask(here.repeat.id, owner, west);
  await deleteRecurringTask(there.repeat.id, owner, east);
});

test("edits start with the next day and pausing stops new tasks", async () => {
  const { repeat } = await createRecurringTask(
    owner,
    west,
    { title: "Run", weekdays: monWedFri },
    mondayMorning,
  );
  const edited = await updateRecurringTask(
    repeat.id,
    owner,
    west,
    { title: "Run 5k", weekdays: [1, 2] },
    mondayMorning,
  );
  expect(edited).toMatchObject({ title: "Run 5k", weekdays: [1, 2] });
  expect((await tasksFor(repeat.id)).map((task) => task.title)).toEqual([
    "Run",
  ]);

  await updateRecurringTask(
    repeat.id,
    owner,
    west,
    { paused: true },
    mondayMorning,
  );
  expect(await scheduleRecurringTasks(west, tuesday)).toBe(0);
  expect(await tasksFor(repeat.id)).toHaveLength(1);

  // Resuming on a scheduled day picks today back up, once.
  const resumed = await updateRecurringTask(
    repeat.id,
    owner,
    west,
    { paused: false },
    tuesday,
  );
  expect(resumed.paused).toBe(false);
  expect(await scheduleRecurringTasks(west, tuesday)).toBe(0);
  expect((await tasksFor(repeat.id)).map((task) => task.title)).toEqual([
    "Run",
    "Run 5k",
  ]);

  // Someone else cannot change or remove it.
  await expect(
    updateRecurringTask(repeat.id, peer, west, { paused: true }),
  ).rejects.toThrow("Repeating task not found.");
  await expect(deleteRecurringTask(repeat.id, peer, west)).rejects.toThrow(
    "Repeating task not found.",
  );

  // Stopping keeps every task it made as an ordinary task.
  const made = await tasksFor(repeat.id);
  await deleteRecurringTask(repeat.id, owner, west);
  expect(
    await db.commitment.count({
      where: { id: { in: made.map((task) => task.id) }, recurringTaskId: null },
    }),
  ).toBe(2);
});

test("hourly reconciliation schedules repeats and marks unproven ones missed", async () => {
  const { repeat } = await createRecurringTask(
    peer,
    west,
    { title: "Practice", weekdays: monWedFri, startToday: false },
    new Date("2026-11-08T17:00:00Z"),
  );
  // The member never opens the app on Monday.
  await reconcileMissedTasks(west, mondayMorning);
  const [task] = await tasksFor(repeat.id);
  expect(task.status).toBe("OPEN");
  const result = await reconcileMissedTasks(
    west,
    new Date("2026-11-10T08:00:00Z"),
  );
  expect(result.missed.map((item) => item.id)).toContain(task.id);

  // Leaving the circle ends the repeat and keeps the history.
  await removeCircleMember(peer, west, owner);
  expect(await db.recurringTask.count({ where: { id: repeat.id } })).toBe(0);
  expect(await db.commitment.count({ where: { id: task.id } })).toBe(1);
  expect(await scheduleRecurringTasks(west, wednesday)).toBe(0);
});

test("a person keeps at most twenty repeats per circle", async () => {
  for (let index = 0; index < 20; index++)
    await createRecurringTask(owner, east, {
      title: `Habit ${index}`,
      weekdays: [0],
      startToday: false,
    });
  await expect(
    createRecurringTask(owner, east, { title: "One more", weekdays: [0] }),
  ).rejects.toThrow("up to 20");
});
