import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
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
  // Bun module mocks persist across files, including conflicting picker mocks.
  const tests = new Bun.Glob("tests/**/*.{test,spec}.{js,jsx,ts,tsx}");
  const files = Array.from(tests.scanSync({ cwd: mobile })).sort();
  if (!files.length) throw new Error("No mobile tests found.");
  for (const file of files) await run(mobile, ["bun", "test", `./${file}`]);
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
  // Optional native modules can disappear silently while Metro still succeeds.
  const modules = join(archivedApp, "modules");
  for (const entry of await readdir(modules, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = join(modules, entry.name);
    const config = JSON.parse(
      await readFile(join(directory, "expo-module.config.json"), "utf8"),
    );
    if (!config.platforms?.includes("apple")) continue;
    const files = await readdir(join(directory, "ios"), { recursive: true });
    if (
      !files.some((file) => file.endsWith(".podspec")) ||
      !files.some((file) => /\.(swift|m|mm)$/.test(file))
    ) {
      throw new Error(
        `Incomplete iOS source in the EAS archive for ${entry.name}.`,
      );
    }
  }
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
