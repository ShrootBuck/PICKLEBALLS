import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// This directory contains only generated Expo output.
rmSync("public/expo", { recursive: true, force: true });
const result = spawnSync(
  process.execPath,
  [
    "node_modules/expo/bin/cli",
    "export",
    "--platform",
    "web",
    "--output-dir",
    "../public/expo",
  ],
  {
    cwd: "mobile",
    stdio: "inherit",
    env: { ...process.env, EXPO_NO_TELEMETRY: "1" },
  },
);
if (result.status !== 0) process.exit(result.status ?? 1);
// Keep Expo's hashed files in the existing shared immutable asset store.
function rewrite(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) rewrite(path);
    else if (/\.(html|js|css)$/.test(path)) {
      const source = readFileSync(path, "utf8");
      writeFileSync(
        path,
        source
          .replaceAll("/_expo/", "/_next/static/expo/_expo/")
          .replaceAll("/assets/", "/_next/static/expo/assets/"),
      );
    }
  }
}
rewrite("public/expo");
