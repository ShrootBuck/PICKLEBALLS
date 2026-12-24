import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Page } from "playwright";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const metroPort = Number(process.env.EXPO_FIXTURE_PORT || 8097);
const metro = `http://localhost:${metroPort}`;
const circleId = `workflow-${randomUUID()}`;
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
// Screenshots stay outside the repository.
const shots = "/private/tmp/pb-app-review";
await db.connect();
const browser = await launchFixtureBrowser();
let active: Page | undefined;
async function enter(user: "you" | "eddie") {
  const ctx = await browser.newContext({
    viewport: { width: 414, height: 896 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await ctx.grantPermissions(["local-network-access"], { origin: app });
  const login = await ctx.request.get(
    `http://localhost:3318/login?user=${user}`,
    { maxRedirects: 0 },
  );
  assert.equal(login.status(), 302);
  await ctx.addCookies([
    { name: "pb_active_circle", value: circleId, url: app },
  ]);
  // Expo web uses same-origin HTTP APIs in deployment. Mount only the Metro UI at
  // the fixture's origin; real auth, media tickets, PUTs and verdicts run unchanged.
  await ctx.route(`${app}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.continue();
    const asset = await route.fetch({
      url: `${metro}${url.pathname}${url.search}`,
    });
    return route.fulfill({ response: asset });
  });
  const page = await ctx.newPage();
  page.on("pageerror", (error) => console.error("Page error:", error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.error(message.text().slice(0, 250));
  });
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400)
      console.error(response.status(), new URL(response.url()).pathname);
  });
  page.setDefaultTimeout(60000);
  return page;
}
try {
  await mkdir(shots, { recursive: true });
  await db.query(
    'INSERT INTO "Circle" (id,slug,name,"updatedAt") VALUES ($1,$1,$2,now())',
    [circleId, "Sunday Studio"],
  );
  await db.query(
    "INSERT INTO \"Membership\" (\"userId\",\"circleId\",role) VALUES ('demo-you',$1,'OWNER'), ('demo-eddie',$1,'MEMBER')",
    [circleId],
  );
  const owner = await enter("you");
  active = owner;
  await owner.goto(app);
  await owner.getByRole("button", { name: "New task", exact: true }).click();
  await owner
    .getByRole("textbox", { name: "Task", exact: true })
    .fill("Finish the pink glass study");
  const createResponse = owner.waitForResponse(
    (r) =>
      r.url().endsWith("/api/commitments") && r.request().method() === "POST",
  );
  await owner.getByRole("button", { name: "Add task", exact: true }).click();
  assert.ok((await createResponse).ok());
  await owner
    .getByText("Finish the pink glass study", { exact: true })
    .first()
    .click();
  const chooser = owner.waitForEvent("filechooser");
  await owner.getByRole("button", { name: "Library", exact: true }).click();
  await (await chooser).setFiles("mobile/assets/rose-glass.jpg");
  await owner.getByRole("button", { name: /1 attached/ }).waitFor();
  await owner
    .getByRole("textbox", { name: "Note (optional)" })
    .fill("The highlight and shadow passes are complete.");
  await owner.screenshot({ path: `${shots}/expo-task-proof-phone.png` });
  const submitResponse = owner.waitForResponse(
    (r) => r.url().includes("/proof") && r.request().method() === "POST",
  );
  await owner.getByRole("button", { name: "Submit proof" }).click();
  assert.ok((await submitResponse).ok());
  await owner
    .getByRole("button", { name: "Your profile", exact: true })
    .click();
  await owner.getByRole("tab", { name: "Tasks", exact: true }).click();
  await owner
    .getByRole("button", {
      name: "Finish the pink glass study, In review",
      exact: true,
    })
    .waitFor();
  await owner.getByRole("tab", { name: "Posts", exact: true }).click();
  await owner
    .getByText("The highlight and shadow passes are complete.", { exact: true })
    .filter({ visible: true })
    .waitFor();
  const peer = await enter("eddie");
  active = peer;
  await peer.goto(app);
  await peer.getByText("Review 1 post", { exact: true }).click();
  await peer
    .getByRole("button", { name: "Review", exact: true })
    .first()
    .click();
  await peer.getByRole("radio", { name: "Approve", exact: true }).click();
  await peer
    .getByRole("textbox", { name: "Why it checks out" })
    .fill("Both passes are visible in the submitted image.");
  const verdict = peer.waitForResponse(
    (r) =>
      r.url().includes("/post-reviews/media") &&
      r.request().method() === "POST",
  );
  await peer.getByRole("button", { name: "Approve post", exact: true }).click();
  assert.ok((await verdict).ok());
  const persisted = await db.query(
    'SELECT t.status, p."mediaIds", r."reviewerId", r.decision FROM "Commitment" t JOIN "TaskProof" tp ON tp."commitmentId"=t.id JOIN "Post" p ON p.id=tp.id JOIN "PostApproval" r ON r."postId"=p.id WHERE t."circleId"=$1',
    [circleId],
  );
  assert.equal(persisted.rowCount, 1);
  const row = persisted.rows[0];
  assert.equal(row.status, "VERIFIED");
  assert.equal(row.decision, "APPROVED");
  assert.equal(row.reviewerId, "demo-eddie");
  assert.equal(row.mediaIds.length, 1);
  // Reload to ensure the conversation and proof are reconstructed from the backend.
  await peer.reload();
  await peer
    .getByText("Both passes are visible in the submitted image.", {
      exact: true,
    })
    .first()
    .waitFor();
  await peer.screenshot({ path: `${shots}/expo-peer-review-phone.png` });
  console.log(
    "Expo phone layout: created task, uploaded real JPEG, submitted proof, and verified it with a different circle member.",
  );
} catch (error) {
  if (active)
    console.error((await active.locator("body").innerText()).slice(-4000));
  throw error;
} finally {
  await browser.close();
  await db.query('DELETE FROM "Circle" WHERE id=$1', [circleId]);
  await db.end();
}
