import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export async function compatibility(root = process.cwd()) {
  const policy = JSON.parse(
    await readFile(join(root, "deploy/compatibility.json"), "utf8"),
  );
  if (
    !Number.isSafeInteger(policy.generation) ||
    policy.generation < 1 ||
    policy.generation > 1000 ||
    !/^\d+_\w+$/.test(policy.protectedAfter)
  )
    throw new Error("Invalid deployment compatibility policy.");
  return policy;
}

// This deliberately errs on the side of requiring a preparation release.
// The declaration is still a human-reviewed contract, not a SQL safety proof.
export function needsPreparation(sql, relaxedChecks = []) {
  let normalized = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  // Explicitly reviewed CHECK relaxations expand accepted data without retiring
  // readers or deleting rows. Match the whole statement so the exception cannot
  // hide another drop, CASCADE, or a different table's constraint.
  for (const check of relaxedChecks) {
    if (
      !check ||
      !/^[A-Za-z][A-Za-z0-9_]*$/.test(check.table) ||
      !/^[A-Za-z][A-Za-z0-9_]*$/.test(check.constraint)
    )
      throw new Error("Invalid relaxedChecks declaration.");
    const statement = new RegExp(
      `(^|;)\\s*ALTER\\s+TABLE\\s+"${check.table}"\\s+DROP\\s+CONSTRAINT\\s+"${check.constraint}"\\s*;`,
      "g",
    );
    if (!statement.test(normalized))
      throw new Error("relaxedChecks must name an exact constraint drop.");
    normalized = normalized.replace(statement, "$1");
  }
  return /\b(?:DROP\s+(?:TABLE|COLUMN|TYPE|CONSTRAINT)|TRUNCATE|RENAME\s+(?:TO|COLUMN)|ALTER\s+(?:COLUMN\s+)?["\w]+\s+(?:TYPE|SET\s+(?:DATA\s+TYPE|NOT\s+NULL)))\b/i.test(
    normalized,
  );
}

export async function migrationPolicy(root, applied = new Set()) {
  const policy = await compatibility(root);
  let required = 1;
  for (const name of (await readdir(join(root, "prisma/migrations")))
    .filter((name) => /^\d/.test(name))
    .sort()) {
    if (name <= policy.protectedAfter || applied.has(name)) continue;
    const folder = join(root, "prisma/migrations", name);
    let declaration;
    try {
      declaration = JSON.parse(
        await readFile(join(folder, "deployment.json"), "utf8"),
      );
    } catch {
      throw new Error(
        `${name}: add deployment.json describing compatibility before deploying.`,
      );
    }
    if (
      typeof declaration.reason !== "string" ||
      declaration.reason.length < 15
    )
      throw new Error(
        `${name}: explain why existing clients and servers remain compatible.`,
      );
    if (declaration.kind === "expand") {
      if (
        needsPreparation(
          await readFile(join(folder, "migration.sql"), "utf8"),
          declaration.relaxedChecks,
        )
      )
        throw new Error(
          `${name}: destructive SQL requires a preparation release and a contract migration.`,
        );
    } else if (declaration.kind === "contract") {
      if (
        !Number.isSafeInteger(declaration.requiresGeneration) ||
        declaration.requiresGeneration < 2 ||
        declaration.requiresGeneration > policy.generation
      )
        throw new Error(
          `${name}: contract migrations require an already deployed generation (at least 2).`,
        );
      required = Math.max(required, declaration.requiresGeneration);
    } else
      throw new Error(`${name}: expected expand or contract deployment kind.`);
  }
  return { ...policy, required };
}

// Hold until the process exits, including while requests/jobs drain. A session
// lock disappears automatically if a container dies; there are no stale leases.
export async function enterGeneration(db, generation) {
  await db.query("SELECT pg_advisory_lock_shared(706270, $1)", [generation]);
  const { rows } = await db.query(
    'SELECT "minimumGeneration" FROM "DeploymentCompatibility" WHERE id = 1',
  );
  if (rows.length !== 1 || generation < rows[0].minimumGeneration)
    throw new Error(
      "This release was retired by a database cleanup. Deploy a compatible release.",
    );
}

export async function prepareContract(db, required) {
  if (required <= 1) return;
  // Fail before touching schema if any old web/worker process is still alive.
  for (let generation = 1; generation < required; generation++) {
    const { rows } = await db.query(
      "SELECT pg_try_advisory_lock(706270, $1) AS acquired",
      [generation],
    );
    if (!rows[0].acquired)
      throw new Error(
        `Database cleanup blocked: generation ${generation} is still running. Deploy the preparation release to web and worker first.`,
      );
  }
  // Fence retired images before releasing locks, including if Prisma fails.
  // Never lower this floor during rollback; fix forward with compatible code.
  const { rows } = await db.query(
    "SELECT to_regclass('public.\"DeploymentCompatibility\"') AS name",
  );
  // A fresh installation creates this table in the migration batch. Keep the
  // exclusive locks and fence it immediately after that batch, before startup.
  if (rows[0].name)
    await db.query(
      'UPDATE "DeploymentCompatibility" SET "minimumGeneration" = GREATEST("minimumGeneration", $1) WHERE id = 1',
      [required],
    );
}
