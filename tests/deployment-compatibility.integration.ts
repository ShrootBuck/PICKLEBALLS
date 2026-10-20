import { expect, test } from "bun:test";
import { Client } from "pg";
import { getPrisma } from "@/lib/prisma";
import { checkReadiness } from "@/lib/readiness";
import { enterGeneration, prepareContract } from "../deploy/compatibility.mjs";

const url = process.env.DIRECT_DATABASE_URL;
if (
  process.env.PB_TEST_DATABASE !== "disposable-docker" ||
  !url ||
  new URL(url).hostname !== "127.0.0.1"
)
  throw new Error("Compatibility tests require disposable loopback Postgres.");

test("cleanup cannot break a running web/worker, and retired images cannot restart", async () => {
  const old = new Client({ connectionString: url });
  const next = new Client({ connectionString: url });
  const migration = new Client({ connectionString: url });
  await Promise.all([old.connect(), next.connect(), migration.connect()]);
  try {
    await enterGeneration(old, 1);
    await enterGeneration(next, 2);
    await expect(prepareContract(migration, 2)).rejects.toThrow(
      "still running",
    );
    expect(
      (
        await migration.query(
          'SELECT "minimumGeneration" FROM "DeploymentCompatibility" WHERE id=1',
        )
      ).rows[0].minimumGeneration,
    ).toBe(1);
    await old.query("SELECT pg_advisory_unlock_all()");
    await prepareContract(migration, 2);
    await migration.query("SELECT pg_advisory_unlock_all()");
    await expect(enterGeneration(old, 1)).rejects.toThrow("retired");
    await enterGeneration(next, 2);
  } finally {
    await migration.query(
      'UPDATE "DeploymentCompatibility" SET "minimumGeneration"=1 WHERE id=1',
    );
    await Promise.all([old.end(), next.end(), migration.end()]);
  }
});

test("readiness rejects a database that answers SELECT 1 but cannot render real pages", async () => {
  const db = new Client({ connectionString: url });
  await db.connect();
  let renamed = false;
  try {
    await checkReadiness();
    await db.query(
      'ALTER TABLE "Commitment" RENAME COLUMN title TO readiness_probe',
    );
    renamed = true;
    expect((await db.query("SELECT 1 AS ok")).rows[0].ok).toBe(1);
    await expect(checkReadiness()).rejects.toThrow();
  } finally {
    if (renamed)
      await db.query(
        'ALTER TABLE "Commitment" RENAME COLUMN readiness_probe TO title',
      );
    await checkReadiness();
    await db.end();
    await getPrisma().$disconnect();
  }
});

test("the production process wrapper keeps its lease while its child drains", async () => {
  const db = new Client({ connectionString: url });
  await db.connect();
  const child = Bun.spawn(
    [
      "node",
      "deploy/run.mjs",
      "--input-type=module",
      "-e",
      `
    process.once('SIGTERM', () => setTimeout(() => process.exit(0), 500));
    setInterval(() => {}, 1000);
    console.log('ready');
  `,
    ],
    {
      env: { ...process.env, PB_SELF_HOSTED: "true" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  try {
    const reader = child.stdout.getReader();
    const chunk = await reader.read();
    expect(new TextDecoder().decode(chunk.value)).toContain("ready");
    reader.releaseLock();
    child.kill("SIGTERM");
    await expect(prepareContract(db, 2)).rejects.toThrow("still running");
    expect(await child.exited).toBe(0);
    await prepareContract(db, 2);
  } finally {
    child.kill();
    await db.query(
      'UPDATE "DeploymentCompatibility" SET "minimumGeneration"=1 WHERE id=1',
    );
    await db.end();
  }
}, 10000);
