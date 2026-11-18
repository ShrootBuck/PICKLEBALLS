import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Page } from "playwright";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

// Mirrors SUPER_ADMIN_DISCORD_ID; that module is server-only.
const SUPER_ADMIN_DISCORD_ID = "1104218586039455774";
const origin = "http://localhost:3317";
const output = process.env.PB_SHOT_DIR ?? "/private/tmp/pb-admin";
await mkdir(output, { recursive: true });
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const previous = (
  await db.query('SELECT "discordId" FROM "User" WHERE id = $1', ["demo-you"])
).rows[0].discordId;
await db.query('UPDATE "User" SET "discordId" = $1 WHERE id = $2', [
  SUPER_ADMIN_DISCORD_ID,
  "demo-you",
]);
const circleId = (
  await db.query(
    'SELECT "circleId" FROM "Membership" WHERE "userId" = $1 ORDER BY "createdAt" LIMIT 1',
    ["demo-you"],
  )
).rows[0].circleId as string;

const browser = await launchFixtureBrowser();
const errors: string[] = [];

async function checkPage(page: Page, path: string, heading: string) {
  await page.goto(`${origin}${path}`);
  await page.getByRole("heading", { name: heading, exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `${path} overflows horizontally by ${overflow}px`);
}

const pages = [
  { path: "/superadmin", heading: "Admin console", name: "overview" },
  { path: "/superadmin/users", heading: "Users", name: "users" },
  { path: "/superadmin/users/demo-you", heading: "", name: "user" },
  { path: "/superadmin/circles", heading: "Circles", name: "circles" },
  { path: `/superadmin/circles/${circleId}`, heading: "", name: "circle" },
];

try {
  const userName = (
    await db.query('SELECT name FROM "User" WHERE id = $1', ["demo-you"])
  ).rows[0].name as string;
  const circleName = (
    await db.query('SELECT name FROM "Circle" WHERE id = $1', [circleId])
  ).rows[0].name as string;
  pages[2].heading = userName;
  pages[4].heading = circleName;

  for (const viewport of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    await context.request.get("http://localhost:3318/login", {
      maxRedirects: 0,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on("pageerror", (error) => errors.push(error.message));
    for (const target of pages) {
      await checkPage(page, target.path, target.heading);
      // The console scrolls inside its own pane, so grow the viewport to fit it.
      const extra = await page.evaluate(() => {
        const pane = document.querySelector(".admin-content");
        return pane ? pane.scrollHeight - pane.clientHeight : 0;
      });
      if (extra > 0)
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height + extra,
        });
      await page.waitForFunction(() => {
        const pane = document.querySelector(".admin-content");
        return !pane || pane.scrollHeight <= pane.clientHeight + 1;
      });
      await page.screenshot({
        path: `${output}/${target.name}-${viewport.name}.png`,
      });
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
    }
    await context.close();
  }

  // Ordinary members must not discover the console.
  const member = await browser.newContext({ serviceWorkers: "block" });
  await member.request.get("http://localhost:3318/login?user=eddie", {
    maxRedirects: 0,
  });
  // Streaming sends the not-found UI with a 200 status, so check the content.
  for (const path of ["/superadmin", "/superadmin/users"]) {
    const body = await (await member.request.get(`${origin}${path}`)).text();
    assert.match(body, /not found/i, `${path} should look missing`);
    assert.doesNotMatch(body, /Admin console sections|Total users/);
  }
  await member.close();

  assert.deepEqual(errors, []);
  console.log(`Admin console renders verified. Screenshots in ${output}`);
} finally {
  await db.query('UPDATE "User" SET "discordId" = $1 WHERE id = $2', [
    previous,
    "demo-you",
  ]);
  await browser.close();
  await db.end();
}
