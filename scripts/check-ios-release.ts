import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const mobile = join(root, "mobile");
const scratch = await mkdtemp(join(tmpdir(), "pickle-balls-ios-check-"));
const archive = join(scratch, "archive");
const archivedApp = join(archive, "mobile");
const dist = join(scratch, "dist");

async function run(
  cwd: string,
  command: string[],
  env: Record<string, string> = {},
) {
  console.log(`\n[iOS release] ${command.join(" ")}`);
  const child = Bun.spawn(command, {
    cwd,
    env: { ...process.env, CI: "1", ...env },
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  const status = await child.exited;
  if (status !== 0) throw new Error(`${command[0]} exited with ${status}.`);
}

try {
  // Shared type-only imports use the web project's generated Prisma types.
  // Install the locked root and mobile dependencies before invoking this gate.
  await run(mobile, ["bun", "run", "typecheck"]);
  await run(mobile, ["bun", "test", "./tests"]);
  await run(root, ["bun", "run", "test"]);

  // Use the same archive selection as EAS Build. An in-repo Metro export could
  // resolve shared source and packages that never reach the build machine.
  await run(mobile, [
    "eas",
    "build:inspect",
    "--platform",
    "ios",
    "--stage",
    "archive",
    "--profile",
    "production",
    "--output",
    archive,
  ]);
  await run(archivedApp, [
    "npm",
    "ci",
    "--include=dev",
    "--no-audit",
    "--no-fund",
  ]);
  await run(
    archivedApp,
    [
      "node_modules/.bin/expo",
      "export",
      "--platform",
      "ios",
      "--clear",
      "--output-dir",
      dist,
    ],
    { NODE_ENV: "production", EXPO_NO_DOTENV: "1" },
  );

  const metadata = JSON.parse(
    await readFile(join(dist, "metadata.json"), "utf8"),
  );
  const bundle: string | undefined = metadata.fileMetadata?.ios?.bundle;
  if (!bundle || !(await stat(join(dist, bundle))).size)
    throw new Error("Expo did not produce a non-empty iOS production bundle.");
  console.log(`\nVerified iOS production bundle: ${bundle}`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
