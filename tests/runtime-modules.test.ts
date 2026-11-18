import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageClosure } from "../deploy/collect-runtime-modules.mjs";

function write(root: string, path: string, manifest: object) {
  mkdirSync(join(root, path), { recursive: true });
  writeFileSync(join(root, path, "package.json"), JSON.stringify(manifest));
}

test("runtime modules include transitive and nested dependencies only", () => {
  const root = mkdtempSync(join(tmpdir(), "pb-runtime-modules-"));
  try {
    write(root, "node_modules/cli", {
      name: "cli",
      dependencies: { shared: "1", nested: "2" },
      optionalDependencies: { absent: "1" },
    });
    write(root, "node_modules/cli/node_modules/nested", {
      name: "nested",
      version: "2",
      dependencies: { shared: "1" },
    });
    write(root, "node_modules/nested", { name: "nested", version: "1" });
    write(root, "node_modules/shared", {
      name: "shared",
      exports: { ".": "./index.js" },
    });
    write(root, "node_modules/@scope/db", {
      name: "@scope/db",
      dependencies: { shared: "1" },
    });
    write(root, "node_modules/unused", { name: "unused" });

    expect(packageClosure(root, ["cli", "@scope/db"])).toEqual([
      "node_modules/@scope/db",
      "node_modules/cli",
      "node_modules/cli/node_modules/nested",
      "node_modules/shared",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
