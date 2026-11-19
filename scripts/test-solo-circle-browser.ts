import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Page } from "playwright";
import { ACTIVE_CIRCLE_COOKIE } from "@/lib/circle-cookie";
import { dateKey } from "@/lib/time";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

// Solo circles: invite nudges, solo empty states, and Mark done without proof.
const app = "http://localhost:3317";
const output = process.env.PB_SCREENSHOT_DIR;
if (output) await mkdir(output, { recursive: true });
const zone = "America/Phoenix";
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const circleId = `solo_${randomUUID()}`;
await db.query(
  'INSERT INTO "Circle" (id, slug, name, "timeZone", "updatedAt") VALUES ($1, $2, $3, $4, now())',
  [circleId, circleId, "Just me", zone],
);
await db.query(
  'INSERT INTO "Membership" ("userId", "circleId", role) VALUES ($1, $2, $3)',
  ["demo-you", circleId, "OWNER"],
);
async function addTask(title: string) {
  await db.query(
    `INSERT INTO "Commitment" (id, "userId", "circleId", day, title, "dueAt", "requiredApprovals", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, now() + interval '6 hours', 0, now())`,
    [randomUUID(), "demo-you", circleId, dateKey(zone), title],
  );
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `${page.url()} overflows by ${overflow}px`);
}

const browser = await launchFixtureBrowser();
try {
  for (const client of ["desktop", "mobile"] as const) {
    const mobile = client === "mobile";
    await addTask(mobile ? "Read two chapters" : "Finish UC essay draft");
    await addTask(mobile ? "Go for a run" : "Practice piano for 30 minutes");
    const ctx = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 960 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    await ctx.request.get("http://localhost:3318/login", { maxRedirects: 0 });
    await ctx.addCookies([
      { name: ACTIVE_CIRCLE_COOKIE, value: circleId, url: app },
    ]);
    const page = await ctx.newPage();
    await page.goto(app);
    await page
      .getByRole("heading", { name: "It's just you in here" })
      .waitFor();
    await settle(page);
    const markDone = page.getByRole("button", { name: "Mark done" });
    // Earlier passes leave their unfinished tasks in the same circle.
    const open = await markDone.count();
    assert.ok(open >= 2, `expected open tasks, saw ${open}`);
    await page.getByRole("button", { name: "Get invite link" }).click();
    const link = page.getByLabel("Invite link");
    await link.waitFor();
    assert.match(await link.inputValue(), /\/join\/group_/);
    await page.screenshot({
      path: `${output ?? "/private/tmp"}/${client}-today.png`,
      fullPage: true,
      animations: "disabled",
    });
    await markDone.first().click();
    await markDone.nth(open - 1).waitFor({ state: "detached" });
    await page.getByText("Verified", { exact: true }).nth(1).waitFor();
    await settle(page);
    assert.equal(await markDone.count(), open - 1);
    if (output)
      await page.screenshot({
        path: `${output}/${client}-today-done.png`,
        fullPage: true,
        animations: "disabled",
      });
    await page.goto(`${app}/squad`);
    await page.getByText("Nobody to review yet").waitFor();
    await settle(page);
    if (output)
      await page.screenshot({
        path: `${output}/${client}-review.png`,
        fullPage: true,
        animations: "disabled",
      });
    await page.goto(`${app}/squad?view=members`);
    await page.getByText("Invite friends to keep each other honest").waitFor();
    await settle(page);
    if (output)
      await page.screenshot({
        path: `${output}/${client}-members.png`,
        fullPage: true,
        animations: "disabled",
      });
    await ctx.close();
  }
  console.log("Solo circle browser checks passed.");
} finally {
  await browser.close();
  await db.query('DELETE FROM "Circle" WHERE id = $1', [circleId]);
  await db.end();
}
