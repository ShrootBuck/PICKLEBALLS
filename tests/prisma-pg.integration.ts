import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

test("Node production driver keeps relation reads and transaction cleanup serialized", () => {
  if (
    process.env.PB_TEST_DATABASE !== "disposable-docker" ||
    new URL(process.env.DATABASE_URL || "http://invalid").hostname !==
      "127.0.0.1"
  )
    throw new Error("Use bun run test:integration with disposable Postgres.");
  const result = spawnSync(
    "node",
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/fixtures/prisma-pg-node.ts",
    ],
    {
      env: {
        ...process.env,
        NODE_OPTIONS: "",
        NEXT_PUBLIC_POSTHOG_ENABLED: "false",
      },
      encoding: "utf8",
      timeout: 20_000,
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  expect(result.stderr).not.toContain("Calling client.query()");
  expect(result.stdout).toContain("Transaction serialization verified");
});
