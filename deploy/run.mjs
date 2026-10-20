import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { compatibility, enterGeneration } from "./compatibility.mjs";

// This parent owns the database compatibility lease for its child's entire
// lifetime. Withdraw a web instance from proxy routing before asking Next to
// drain its requests; otherwise the proxy can route new work to a closed port.
const web = process.argv[2] === "--web";
const drainFile = web
  ? join(tmpdir(), `pickleballs-draining-${process.pid}`)
  : undefined;
let shutdown;
const db = new pg.Client({
  connectionString: process.env.DIRECT_DATABASE_URL,
  application_name: "pickleballs-deployment-lease",
  keepAlive: true,
  keepAliveInitialDelayMillis: 5000,
});
let child;
let lost = false;
db.on("error", () => {
  lost = true;
  console.error(
    "Database compatibility connection lost; stopping this instance.",
  );
  child?.kill("SIGKILL");
});
try {
  if (process.env.PB_SELF_HOSTED !== "true" || !process.env.DIRECT_DATABASE_URL)
    throw new Error("The production runner requires direct Postgres.");
  await db.connect();
  const { generation } = await compatibility();
  await enterGeneration(db, generation);
  if (lost) throw new Error("Database compatibility connection lost.");
  if (drainFile) rmSync(drainFile, { force: true });
  child = spawn(process.execPath, process.argv.slice(web ? 3 : 2), {
    stdio: "inherit",
    env: { ...process.env, ...(drainFile ? { PB_DRAIN_FILE: drainFile } : {}) },
  });
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => {
      if (shutdown) return;
      if (drainFile) {
        writeFileSync(drainFile, "draining\n");
        // Traefik probes every three seconds. Keep serving during its discovery
        // and health-check window, then let Next finish existing requests.
        shutdown = setTimeout(() => child.kill(signal), 10_000);
      } else child.kill(signal);
    });
  process.exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      resolve(lost ? 1 : (code ?? (signal ? 1 : 0))),
    );
  });
} finally {
  clearTimeout(shutdown);
  if (drainFile) rmSync(drainFile, { force: true });
  await db.end();
}
