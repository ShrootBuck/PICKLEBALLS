import { spawn } from "node:child_process";
import pg from "pg";
import { compatibility, enterGeneration } from "./compatibility.mjs";

// This parent owns the database compatibility lease for its child's entire
// lifetime. Node/Next retains its normal request draining and signal handlers.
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
  child = spawn(process.execPath, process.argv.slice(2), { stdio: "inherit" });
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => child.kill(signal));
  process.exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      resolve(lost ? 1 : (code ?? (signal ? 1 : 0))),
    );
  });
} finally {
  await db.end();
}
