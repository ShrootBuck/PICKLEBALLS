// Exercise the real unload guard without a server or database.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const bundle = await Bun.build({
  entrypoints: ["lib/deployment-client.ts", "lib/app-refresh.ts"],
  target: "browser",
  format: "esm",
  splitting: true,
});
assert.ok(bundle.success, String(bundle.logs));
const browser = await (process.argv.includes("--webkit")
  ? webkit
  : chromium
).launch();
try {
  const page = await browser.newPage();
  const assets = new Map(
    await Promise.all(
      bundle.outputs.map(
        async (output) =>
          [
            new URL(output.path, "http://unload.test/").pathname,
            await output.text(),
          ] as const,
      ),
    ),
  );
  await page.route("http://unload.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      contentType: path === "/" ? "text/html" : "text/javascript",
      body:
        path === "/"
          ? '<form id="editor"><input id="title"></form><button form="editor" id="save">Save</button><div role="dialog"></div>'
          : (assets.get(path) ?? ""),
    });
  });
  await page.goto("http://unload.test/");
  const result = await page.evaluate(async () => {
    const deploymentUrl = "/deployment-client.js";
    const refreshUrl = "/app-refresh.js";
    const deployment = await import(deploymentUrl);
    const refresh = await import(refreshUrl);
    const cleanup = deployment.installDeploymentRecovery();
    const warns = () =>
      !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const results: Record<string, boolean> = {};
    results.emptyDialog = warns();
    const title = document.querySelector<HTMLInputElement>("#title");
    if (!title) throw new Error("Missing title field");
    title.focus();
    title.value = "My task";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    results.dirtyDialog = warns();
    document.querySelector<HTMLButtonElement>("#save")?.focus();
    await refresh.appFetch("/save", { method: "POST" });
    results.savedClosingDialog = warns();
    document.querySelector('[role="dialog"]')?.remove();
    results.savedPage = warns();
    const releaseDraft = deployment.holdDeployment();
    results.closedDraft = warns();
    releaseDraft();
    let unsaved = true;
    const stopTracking = deployment.holdDeployment(() => unsaved);
    results.liveDraft = warns();
    unsaved = false;
    results.acceptedDraft = warns();
    stopTracking();
    const releaseMutation = refresh.holdAppRefresh();
    results.pendingWrite = warns();
    releaseMutation();
    results.finishedWrite = warns();
    cleanup();
    return results;
  });
  assert.deepEqual(result, {
    emptyDialog: false,
    dirtyDialog: true,
    savedClosingDialog: false,
    savedPage: false,
    closedDraft: true,
    liveDraft: true,
    acceptedDraft: false,
    pendingWrite: true,
    finishedWrite: false,
  });
  console.log(
    "Unload guard: empty and saved dialogs do not warn; unsaved edits, closed drafts, and pending writes remain protected.",
  );
} finally {
  await browser.close();
}
