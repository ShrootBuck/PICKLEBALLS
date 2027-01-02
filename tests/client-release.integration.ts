import { expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL ?? "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Use disposable Postgres only.");
mock.module("server-only", () => ({}));
const { getPrisma } = await import("@/lib/prisma");
const { observeRelease, mobileObservation } = await import(
  "@/lib/client-release"
);
const { listSessionVersions } = await import("@/lib/super-admin-data");

test("version reporting separates sessions, tracks OTA changes and expires with sign-out", async () => {
  const db = getPrisma();
  const id = randomUUID();
  const second = randomUUID();
  const user = await db.user.create({
    data: { id, email: id + "@example.invalid", name: id },
  });
  try {
    await db.session.createMany({
      data: [id, second].map((session) => ({
        id: session,
        token: randomUUID(),
        userId: user.id,
        expiresAt: new Date(Date.now() + 86400000),
      })),
    });
    const base = {
      version: "1.2.3",
      build: "17",
      updateId: "embedded",
      channel: "production",
      runtime: "fixture",
    };
    const ios = mobileObservation(JSON.stringify(base));
    await observeRelease(id, ios);
    await observeRelease(second, mobileObservation(null));
    expect(mobileObservation("{")).toEqual(mobileObservation(null));
    expect(
      mobileObservation(JSON.stringify({ ...base, sessionId: id })),
    ).toEqual(mobileObservation(null));
    const initial = await listSessionVersions(id, 1);
    expect(initial.total).toBe(2);
    const updateId = randomUUID();
    await observeRelease(
      id,
      mobileObservation(JSON.stringify({ ...base, updateId })),
    );
    expect((await listSessionVersions(updateId, 1)).sessions[0]).toMatchObject({
      id,
      build: "17",
      updateId,
    });
    expect(await db.clientRelease.count({ where: { sessionId: id } })).toBe(1);
    await db.session.delete({ where: { id } });
    await observeRelease(id, ios);
    expect(await db.clientRelease.count({ where: { sessionId: id } })).toBe(0);
    await db.session.update({
      where: { id: second },
      data: { expiresAt: new Date(0) },
    });
    expect((await listSessionVersions(id, 1)).total).toBe(0);
  } finally {
    await db.user.delete({ where: { id } });
  }
});
