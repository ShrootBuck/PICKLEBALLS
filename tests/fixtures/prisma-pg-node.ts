import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { getPrisma } from "@/lib/prisma";

if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  new URL(process.env.DATABASE_URL || "http://invalid").hostname !== "127.0.0.1"
)
  throw new Error("Disposable Postgres required.");

const db = getPrisma();
const id = `pg-serialization-${randomUUID()}`;
const warnings: Error[] = [];
process.on("warning", (warning) => warnings.push(warning));
try {
  await db.user.create({
    data: { id, name: id, email: `${id}@example.invalid` },
  });
  await db.circle.create({ data: { id, name: "Original", slug: id } });
  await db.streak.create({
    data: {
      id,
      userId: id,
      circleId: id,
      title: id,
      kind: "QUIT",
      visibility: "CIRCLE",
    },
  });

  // This single Prisma call fans out three relation queries on one pg client.
  // It reproduced the production warning before the adapter queue was added.
  const streak = await db.$transaction((tx) =>
    tx.streak.findUniqueOrThrow({
      where: { id },
      include: { entries: true, schedules: true, breaks: true },
    }),
  );
  assert.deepEqual(
    [streak.entries, streak.schedules, streak.breaks],
    [[], [], []],
  );

  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.circle.update({
        where: { id },
        data: { name: "Must roll back" },
      });
      await Promise.all([
        tx.$queryRaw`SELECT 1 AS value FROM pg_sleep(0.02)`,
        tx.$queryRaw`SELECT 1 / 0`,
        tx.circle.findUnique({ where: { id } }),
      ]);
    }),
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2010",
  );
  assert.equal(
    (await db.circle.findUniqueOrThrow({ where: { id } })).name,
    "Original",
  );

  // A savepoint rollback must preserve earlier changes and leave the session usable.
  await db.$transaction(async (tx) => {
    await tx.circle.update({ where: { id }, data: { name: "Committed" } });
    await tx.$executeRawUnsafe("SAVEPOINT regression");
    await tx.circle.update({
      where: { id },
      data: { name: "Rolled back to savepoint" },
    });
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT regression");
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT regression");
  });
  assert.equal(
    (await db.circle.findUniqueOrThrow({ where: { id } })).name,
    "Committed",
  );

  // The serialization boundary must not accidentally become global to the pool.
  const pids = await Promise.all(
    [1, 2].map(() =>
      db.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT 1 AS value FROM pg_sleep(0.05)`;
        return row.pid;
      }),
    ),
  );
  assert.notEqual(pids[0], pids[1]);
  await setImmediate();
  assert.equal(
    warnings.filter((warning) =>
      warning.message.includes("Calling client.query()"),
    ).length,
    0,
  );
  console.log("Transaction serialization verified");
} finally {
  await db.user.deleteMany({ where: { id } });
  await db.circle.deleteMany({ where: { id } });
  await db.$disconnect();
}
