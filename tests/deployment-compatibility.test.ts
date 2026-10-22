import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationPolicy, needsPreparation } from "../deploy/compatibility.mjs";

test("every new migration declares rolling-release compatibility", async () => {
  const policy = await migrationPolicy(process.cwd());
  expect(policy.required).toBeLessThanOrEqual(policy.generation);
});

test("column removal, renames and type changes require preparation", () => {
  for (const sql of [
    'ALTER TABLE "Commitment" DROP COLUMN "goalId";',
    'DROP TABLE "Goal";',
    'ALTER TABLE "User" RENAME COLUMN name TO label;',
    'ALTER TABLE "User" ALTER COLUMN "name" TYPE INTEGER;',
    'ALTER TABLE "User" ALTER COLUMN "name" SET NOT NULL;',
    'TRUNCATE "User";',
  ])
    expect(needsPreparation(sql)).toBe(true);
  expect(
    needsPreparation('ALTER TABLE "User" ADD COLUMN "optional" TEXT;'),
  ).toBe(false);
});

test("missing or mislabeled declarations cannot bypass the runtime gate", async () => {
  const root = await mkdtemp(join(tmpdir(), "pb-compatibility-"));
  const migration = join(root, "prisma/migrations/20261021000000_cleanup");
  try {
    await mkdir(join(root, "deploy"));
    await mkdir(migration, { recursive: true });
    await writeFile(
      join(root, "deploy/compatibility.json"),
      JSON.stringify({
        generation: 2,
        protectedAfter: "20261020013040_remove_goals",
      }),
    );
    await writeFile(
      join(migration, "migration.sql"),
      'ALTER TABLE "User" DROP COLUMN obsolete;',
    );
    await expect(migrationPolicy(root)).rejects.toThrow("add deployment.json");
    await writeFile(
      join(migration, "deployment.json"),
      JSON.stringify({
        kind: "expand",
        reason: "An incorrectly classified removal.",
      }),
    );
    await expect(migrationPolicy(root)).rejects.toThrow("destructive SQL");
    await writeFile(
      join(migration, "deployment.json"),
      JSON.stringify({
        kind: "contract",
        requiresGeneration: 2,
        reason: "Generation 2 was deployed without reading the obsolete field.",
      }),
    );
    expect((await migrationPolicy(root)).required).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("reviewed CHECK relaxations cannot hide other destructive statements", () => {
  const checks = [
    { table: "DirectConversation", constraint: "DirectConversation_scope" },
  ];
  const drop =
    'ALTER TABLE "DirectConversation" DROP CONSTRAINT "DirectConversation_scope";';
  expect(needsPreparation(drop)).toBe(true);
  expect(needsPreparation(`BEGIN; ${drop} COMMIT;`, checks)).toBe(false);
  expect(needsPreparation(`${drop} DROP TABLE "User";`, checks)).toBe(true);
  expect(
    needsPreparation(
      `${drop} ALTER TABLE "User" DROP CONSTRAINT "other";`,
      checks,
    ),
  ).toBe(true);
  expect(() =>
    needsPreparation(drop.replace(";", " CASCADE;"), checks),
  ).toThrow();
  expect(() =>
    needsPreparation(drop.replace('"DirectConversation"', '"User"'), checks),
  ).toThrow();
  expect(() =>
    needsPreparation(drop, [{ table: ".*", constraint: ".*" }]),
  ).toThrow();
});
