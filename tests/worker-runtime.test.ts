import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

test("the production worker loads before it validates queue configuration", () => {
  // Exercise the actual entry point with Node's production export conditions.
  // Stop at the queue guard so this test cannot connect to a database or run jobs.
  const result = spawnSync(
    "node",
    ["--conditions=react-server", "--import", "tsx", "scripts/worker.ts"],
    {
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...process.env,
        NODE_ENV: "production",
        NODE_OPTIONS: "",
        BACKGROUND_BACKEND: "",
        DATABASE_URL: "",
      },
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(
    "Local worker requires BACKGROUND_BACKEND=postgres and DATABASE_URL.",
  );
});
