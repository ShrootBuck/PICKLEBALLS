import { afterAll, expect, mock, test } from "bun:test";
import { getPrisma } from "@/lib/prisma";

mock.module("server-only", () => ({}));
const {
  sleepBoard,
  setSleepSharing,
  syncSleep,
  publishedSleep,
  parseSleepBatch,
} = await import("@/lib/sleep-server");
if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL ?? "").hostname !== "127.0.0.1"
)
  throw new Error("Disposable DB required.");
const db = getPrisma();
afterAll(() => db.$disconnect());
test("scoped grants, full import, retries, edits, site without circles and removal", async () => {
  const suffix = crypto.randomUUID();
  const makeUser = (name: string) =>
    db.user.create({
      data: { name, email: `${name + suffix}@example.invalid` },
    });
  const a = await makeUser("one"),
    b = await makeUser("two"),
    stranger = await makeUser("outside");
  const sid = crypto.randomUUID();
  const session = await db.session.create({
    data: {
      id: sid,
      userId: a.id,
      token: sid,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const circle = async (name: string) =>
    db.circle.create({ data: { name, slug: name + suffix } });
  const home = await circle("home"),
    other = await circle("other");
  for (const c of [home, other])
    for (const u of [a, b])
      await db.membership.create({ data: { circleId: c.id, userId: u.id } });
  process.env.SLEEP_PUBLISHER_USER_ID = a.id;
  const key = crypto.randomUUID();
  process.env.SLEEP_EXPORT_TOKEN = key;
  const settings = {
    audience: "circle",
    viewerId: a.id,
    action: "enable",
    consent: "sleep-v1",
    circleId: home.id,
  };
  const site = {
    audience: "website",
    viewerId: a.id,
    action: "enable",
    consent: "sleep-v1",
  };
  await expect(
    setSleepSharing(b.id, sid, { ...site, viewerId: b.id }),
  ).rejects.toThrow();
  await expect(
    setSleepSharing(a.id, sid, { ...settings, consent: undefined }),
  ).rejects.toThrow();
  await expect(setSleepSharing(stranger.id, sid, settings)).rejects.toThrow();
  const grant = (await setSleepSharing(a.id, sid, settings)).grant;
  if (!grant) throw new Error("Expected sleep connection");
  const { token, connectionId } = grant;
  const day = "2026-03-01";
  const end = Date.parse(`${day}T11:00:00Z`);
  const sample = {
    id: crypto.randomUUID(),
    timeZone: "America/Phoenix",
    stage: "core",
    start: end - 7200000,
    end,
  };
  const page = { samples: [sample], deleted: [], done: false, batch: 1 };
  expect(() => parseSleepBatch({ ...page, userId: b.id })).toThrow();
  expect(() =>
    parseSleepBatch({ ...page, samples: [{ ...sample, end: sample.start }] }),
  ).toThrow();
  await expect(syncSleep("a".repeat(64), page)).rejects.toThrow();
  await syncSleep(token, page);
  await syncSleep(token, page);
  await expect(syncSleep(token, { ...page, batch: 3 })).rejects.toThrow();
  await syncSleep(token, { ...page, samples: [], done: true, batch: 2 });
  expect(await db.sleepSample.count({ where: { userId: a.id } })).toBe(1);
  const read = () => sleepBoard(b.id, home.id, day, a.id);
  expect((await read()).members[0].nights[0].asleep).toBe(7200000);
  expect((await sleepBoard(b.id, other.id, day, a.id)).members.length).toBe(0);
  await expect(sleepBoard(stranger.id, home.id, day, a.id)).rejects.toThrow();
  await db.userBlock.create({ data: { blockerId: a.id, blockedId: b.id } });
  expect((await read()).members).toHaveLength(0);
  await db.userBlock.deleteMany({ where: { blockerId: a.id } });
  await expect(publishedSleep(key, day)).rejects.toThrow();
  await setSleepSharing(a.id, sid, { ...site, connectionId });
  await expect(publishedSleep("wrong", day)).rejects.toThrow();
  await setSleepSharing(a.id, sid, { ...settings, action: "disable" });
  expect((await read()).members).toHaveLength(0);
  expect((await publishedSleep(key, day)).nights[0].asleep).toBe(7200000);
  await syncSleep(token, {
    batch: 3,
    samples: [{ ...sample, id: crypto.randomUUID(), start: end - 100000 }],
    deleted: [sample.id],
    done: true,
  });
  expect((await publishedSleep(key, day)).nights[0].asleep).toBe(100000);
  await db.membership.deleteMany({ where: { userId: a.id } });
  expect((await publishedSleep(key, day)).nights[0].asleep).toBe(100000);
  expect((await sleepBoard(a.id, null, day, null)).publishing).toBe(true);
  const rotated = (
    await setSleepSharing(a.id, sid, { ...site, action: "reconnect" })
  ).grant;
  if (!rotated) throw new Error("Expected new iPhone connection");
  await expect(syncSleep(token, { ...page, batch: 4 })).rejects.toThrow();
  await syncSleep(rotated.token, page);
  expect((await publishedSleep(key, day)).importing).toBe(true);
  expect((await publishedSleep(key, day)).nights).toHaveLength(0);
  await syncSleep(rotated.token, {
    ...page,
    done: true,
    batch: 2,
    samples: [],
  });
  expect(await db.sleepSample.count({ where: { userId: a.id } })).toBe(1);
  expect((await publishedSleep(key, day)).nights[0].asleep).toBe(7200000);
  // No circle or membership required to revoke and restart the site.
  await setSleepSharing(a.id, sid, { ...site, action: "disable" });
  expect(await db.sleepSample.count({ where: { userId: a.id } })).toBe(0);
  await expect(publishedSleep(key, day)).rejects.toThrow();
  const restarted = (await setSleepSharing(a.id, sid, site)).grant;
  if (!restarted) throw new Error("Expected independent website import");
  await syncSleep(restarted.token, { ...page, done: true });
  expect((await publishedSleep(key, day)).nights[0].asleep).toBe(7200000);
  await db.membership.create({ data: { userId: a.id, circleId: home.id } });
  await setSleepSharing(a.id, sid, {
    ...settings,
    connectionId: restarted.connectionId,
  });
  await setSleepSharing(a.id, sid, { ...site, action: "disable" });
  await expect(publishedSleep(key, day)).rejects.toThrow();
  expect((await read()).members).toHaveLength(1);
  await db.session.delete({ where: { id: session.id } });
  await expect(
    syncSleep(restarted.token, { ...page, batch: 2 }),
  ).rejects.toThrow();
  await db.membership.deleteMany({ where: { userId: a.id } });
  expect(await db.sleepSync.count({ where: { userId: a.id } })).toBe(0);
  expect(await db.sleepSample.count({ where: { userId: a.id } })).toBe(0);
});
