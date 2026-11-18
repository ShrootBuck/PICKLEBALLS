import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { Client } from "pg";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Disposable Postgres required.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { createCircle, updateCircleSettings } = await import("@/lib/circles");
const { createCommitment, reconcileMissedTasks, setCheckIn } = await import(
  "@/lib/tasks"
);
const {
  createStreak,
  addStreakEntry,
  changeStreak,
  getStreakDetail,
  sendStreakReminders,
} = await import("@/lib/streaks");
const db = getPrisma();
const owner = "zone-owner",
  peer = "zone-peer";
let west = "",
  east = "",
  originalFloor = 1;
beforeAll(async () => {
  const [row] = await db.$queryRaw<
    { minimumGeneration: number }[]
  >`SELECT "minimumGeneration" FROM "DeploymentCompatibility" WHERE id=1`;
  originalFloor = row.minimumGeneration;
  await db.user.createMany({
    data: [owner, peer].map((id) => ({
      id,
      name: id,
      email: `${id}@example.invalid`,
    })),
  });
  west = (await createCircle(owner, "West", "America/Los_Angeles")).circle.id;
  east = (await createCircle(owner, "East", "Asia/Kathmandu")).circle.id;
  await db.membership.createMany({
    data: [west, east].map((circleId) => ({ circleId, userId: peer })),
  });
});
afterAll(async () => {
  await db.circle.deleteMany({
    where: { memberships: { some: { userId: owner } } },
  });
  await db.user.deleteMany({ where: { id: { in: [owner, peer] } } });
  // Restore only the isolated fixture's floor for subsequent compatibility tests.
  await db.$executeRaw`UPDATE "DeploymentCompatibility" SET "minimumGeneration"=${originalFloor} WHERE id=1`;
  await db.$disconnect();
});

test("same person can have different check-in days and unchanged 24-hour deadlines", async () => {
  const now = new Date("2026-10-25T04:00:00Z");
  for (const [circleId, day] of [
    [west, "2026-10-24"],
    [east, "2026-10-25"],
  ]) {
    const task = await createCommitment(
      owner,
      circleId,
      { title: "Physics" },
      now,
    );
    expect(task.day.toISOString().slice(0, 10)).toBe(day);
    expect(task.dueAt?.toISOString()).toBe("2026-10-26T04:00:00.000Z");
    await setCheckIn(owner, circleId, "YAY", undefined, now);
    const row = await db.checkIn.findFirstOrThrow({
      where: { userId: owner, circleId },
    });
    expect(row.day.toISOString().slice(0, 10)).toBe(day);
  }
});

test("a planned task stays open until the selected day ends across a clock change", async () => {
  const now = new Date("2026-10-24T20:00:00Z");
  const task = await createCommitment(
    owner,
    west,
    { title: "Send application", dueDay: "2026-11-01" },
    now,
  );
  expect(task.day.toISOString().slice(0, 10)).toBe("2026-11-01");
  expect(task.dueAt.toISOString()).toBe("2026-11-02T07:59:59.999Z");
  for (const [instant, expected] of [
    [new Date(task.dueAt.getTime() - 1), "OPEN"],
    [task.dueAt, "MISSED"],
  ] as const) {
    await reconcileMissedTasks(west, instant);
    expect(
      (await db.commitment.findUniqueOrThrow({ where: { id: task.id } }))
        .status,
    ).toBe(expected);
  }
  for (const dueDay of ["2026-10-23", "2026-02-30"]) {
    await expect(
      createCommitment(owner, west, { title: "Invalid", dueDay }, now),
    ).rejects.toThrow(/due date/);
  }
});

test("owners control zones and edits preserve records, start dates, and retired summaries", async () => {
  await expect(
    updateCircleSettings(peer, west, "West", "Europe/London"),
  ).rejects.toThrow("Only the circle owner");
  await expect(
    updateCircleSettings(owner, west, "West", "Invalid/Zone"),
  ).rejects.toThrow("valid time zone");
  const started = new Date("2026-10-24T06:00:00Z");
  const streak = await createStreak(
    owner,
    west,
    { circleId: west, title: "Reading", kind: "QUIT", visibility: "PRIVATE" },
    started,
  );
  await addStreakEntry(
    streak.id,
    owner,
    west,
    {
      action: "slip",
      occurredAt: "2026-10-23T23:30",
      timeZone: "America/Los_Angeles",
    },
    new Date("2026-10-24T07:00:00Z"),
  );
  await changeStreak(
    streak.id,
    owner,
    west,
    { action: "retire" },
    new Date("2026-10-25T06:00:00Z"),
  );
  const legacy = await db.streak.create({
    data: {
      userId: owner,
      circleId: west,
      title: "Old writer",
      kind: "BUILD",
      visibility: "PRIVATE",
      startedAt: started,
    },
  });
  const before = await getStreakDetail(west, streak.id, owner);
  const tasks = await db.commitment.findMany({ where: { circleId: west } });
  const entries = await db.streakEntry.findMany({
    where: { streakId: streak.id },
  });
  await updateCircleSettings(owner, west, "West", "Pacific/Kiritimati");
  const after = await getStreakDetail(west, streak.id, owner);
  expect(after?.streak.summary).toEqual(before?.streak.summary);
  expect(
    (await db.streak.findUniqueOrThrow({ where: { id: legacy.id } })).startedDay
      ?.toISOString()
      .slice(0, 10),
  ).toBe("2026-10-23");
  expect(await db.commitment.findMany({ where: { circleId: west } })).toEqual(
    tasks,
  );
  expect(
    await db.streakEntry.findMany({ where: { streakId: streak.id } }),
  ).toEqual(entries);
});

test("stale wall-time forms cannot silently move entries to a different calendar", async () => {
  const now = new Date("2026-10-25T04:00:00Z");
  const streak = await createStreak(
    owner,
    east,
    { circleId: east, title: "Practice", kind: "BUILD", visibility: "PRIVATE" },
    now,
  );
  await expect(
    addStreakEntry(
      streak.id,
      owner,
      east,
      { action: "log", day: "2026-10-25" },
      now,
    ),
  ).rejects.toThrow("time zone changed");
  await addStreakEntry(
    streak.id,
    owner,
    east,
    { action: "log", day: "2026-10-25", timeZone: "Asia/Kathmandu" },
    now,
  );
  expect(
    (await getStreakDetail(east, streak.id, owner, now))?.streak.summary
      .todayState,
  ).toBe("done");
});

test("reminders use each circle's local hour and deduplicate fractional offsets", async () => {
  const now = new Date("2026-10-26T03:17:00Z"); // Kathmandu 09:02, Kiritimati 17:17.
  await db.notificationPreference.upsert({
    where: { userId: owner },
    create: { userId: owner, streakMorningHour: 9, streakEveningHour: 23 },
    update: { streakMorningHour: 9, streakEveningHour: 23 },
  });
  for (const circleId of [west, east])
    await createStreak(
      owner,
      circleId,
      { circleId, title: "Remind me", kind: "BUILD", visibility: "PRIVATE" },
      new Date("2026-10-26T00:00:00Z"),
    );
  await sendStreakReminders(now);
  await sendStreakReminders(new Date(now.getTime() + 15 * 60000));
  const rows = await db.notification.findMany({
    where: {
      recipientId: owner,
      dedupeKey: { startsWith: "streak-reminder:morning:" },
    },
  });
  expect(rows.filter((row) => row.circleId === east)).toHaveLength(1);
  expect(rows.filter((row) => row.circleId === west)).toHaveLength(1);
  expect(rows.every((row) => row.dedupeKey?.endsWith(":2026-10-26"))).toBe(
    true,
  );
});

test("a live old runtime blocks new calendars and rollout completion fences old restarts", async () => {
  const legacy = new Client({ connectionString: process.env.DATABASE_URL });
  await legacy.connect();
  try {
    await legacy.query("SELECT pg_advisory_lock_shared(706270, 2)");
    await expect(
      createCircle(owner, "Blocked", "Europe/London"),
    ).rejects.toThrow("finishing its rollout");
    await expect(
      updateCircleSettings(owner, east, "East", "Europe/London"),
    ).rejects.toThrow("finishing its rollout");
    expect(await db.circle.count({ where: { name: "Blocked" } })).toBe(0);
    await legacy.query("SELECT pg_advisory_unlock_shared(706270, 2)");
    await updateCircleSettings(owner, east, "East", "Europe/London");
    const [floor] = await db.$queryRaw<
      { minimumGeneration: number }[]
    >`SELECT "minimumGeneration" FROM "DeploymentCompatibility" WHERE id=1`;
    expect(floor.minimumGeneration).toBe(3);
  } finally {
    await legacy.end();
  }
});
