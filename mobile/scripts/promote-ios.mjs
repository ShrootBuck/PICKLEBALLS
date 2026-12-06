import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const group = process.env.TESTED_GROUP;
const backend = process.env.TESTED_BACKEND;
const sha = /^[a-f0-9]{40}$/;
if (
  !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(group) ||
  !sha.test(backend)
)
  throw new Error(
    "Supply the exact tested preview group UUID and full backend Git SHA.",
  );

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}
function eas(...args) {
  return JSON.parse(
    execFileSync("eas", [...args, "--json"], { encoding: "utf8" }),
  );
}

const previews = eas("update:view", group);
const update = previews.find((item) => item.platform === "ios");
if (
  !update ||
  update.group !== group ||
  update.branch !== "preview" ||
  update.isRollBackToEmbedded ||
  !sha.test(update.gitCommitHash)
)
  throw new Error(
    "The supplied group must be a preview iOS update with a recorded commit.",
  );

// update:view accepts a global group ID. Verify it belongs to this project's branch.
for (let offset = 0; ; offset += 50) {
  const page = eas(
    "update:list",
    "--branch",
    "preview",
    "--platform",
    "ios",
    "--runtime-version",
    update.runtimeVersion,
    "--limit",
    "50",
    "--offset",
    String(offset),
  );
  if (page.currentPage.some((item) => item.group === group)) break;
  if (page.currentPage.length < 50)
    throw new Error("Group missing from this project's preview branch.");
}
const binaries = eas(
  "build:list",
  "--platform",
  "ios",
  "--build-profile",
  "production",
  "--channel",
  "production",
  "--distribution",
  "store",
  "--status",
  "finished",
  "--fingerprint-hash",
  update.runtimeVersion,
  "--limit",
  "1",
);
if (!binaries.length)
  throw new Error("No production iOS binary matches the preview runtime.");

// The device test can use a newer server release when its mobile inputs are unchanged.
const root = git("rev-parse", "--show-toplevel");
const shallow = git("rev-parse", "--is-shallow-repository") === "true";
git(
  "fetch",
  "--no-tags",
  ...(shallow ? ["--unshallow"] : []),
  "origin",
  "+refs/heads/main:refs/remotes/origin/main",
);
git("merge-base", "--is-ancestor", update.gitCommitHash, backend);
git("merge-base", "--is-ancestor", backend, "refs/remotes/origin/main");
const shared = readFileSync(root + "/.easignore", "utf8")
  .split("\n")
  .filter((rule) => rule.startsWith("!/lib/"))
  .map((rule) => rule.slice(2));
git(
  "-C",
  root,
  "diff",
  "--exit-code",
  "--quiet",
  update.gitCommitHash,
  backend,
  "--",
  "mobile",
  ".easignore",
  ...shared,
);

const health = await fetch("https://pickle-balls.com/api/health?release=1", {
  cache: "no-store",
  redirect: "error",
  signal: AbortSignal.timeout(15000),
});
if (!health.ok) throw new Error("Unable to confirm the live backend release.");
const live = await health.json();
if (
  live.status !== "ok" ||
  live.worker?.status !== "ok" ||
  live.deployment !== backend ||
  live.worker.deployment !== backend
)
  throw new Error(
    "Both healthy live services must match the device-tested backend commit.",
  );

// Reuse the exact uploaded assets and bundle. This command does not run Metro.
execFileSync(
  "eas",
  [
    "update:republish",
    "--group",
    group,
    "--destination-channel",
    "production",
    "--platform",
    "ios",
    "--non-interactive",
    "--message",
    `Promote tested preview ${group} at ${update.gitCommitHash}`,
  ],
  { stdio: "inherit" },
);
