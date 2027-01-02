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
const browser = await launchFixtureBrowser();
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
  { path: "/superadmin/versions", heading: "Versions", name: "versions" },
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

  // Exercise the authenticated bootstrap used on iOS foreground and launch.
  for (const [user, release] of [
    [
      "sam",
      {
        version: "1.2.3",
        build: "17",
        channel: "production",
        runtime: "fixture",
        updateId: "embedded",
      },
    ],
    [
      "eddie",
      {
        version: "1.2.3",
        build: "17",
        channel: "production",
        runtime: "fixture",
        updateId: "ca48a283-f9f6-4a0a-a750-b5d6aa2e4548",
      },
    ],
    ["jules", null],
  ] as const) {
    const device = await browser.newContext();
    await device.request.get(`http://localhost:3318/login?user=${user}`, {
      maxRedirects: 0,
    });
    const boot = await device.request.get(`${origin}/api/mobile/bootstrap`, {
      headers: {
        origin,
        ...(release ? { "x-pb-ios-release": JSON.stringify(release) } : {}),
      },
    });
    assert.equal(boot.status(), 200);
    await device.close();
  }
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
    await page.getByText("iOS · Unreported", { exact: true }).first().waitFor();
    await page
      .getByText(/production · Update ca48a283/)
      .first()
      .waitFor();
    await page
      .getByText(/production · Built-in release/)
      .first()
      .waitFor();
    await page.getByRole("link", { name: /iOS 1.2.3 .*ca48a283/ }).click();
    await page.getByText("Matching sessions (1)").waitFor();
    await checkPage(page, "/settings", "Settings");
    const build = page.getByText(/Web build /);
    await build.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${output}/settings-${viewport.name}.png` });
    await context.close();
  }

  // Ordinary members must not discover the console.
  const member = await browser.newContext({ serviceWorkers: "block" });
  await member.request.get("http://localhost:3318/login?user=eddie", {
    maxRedirects: 0,
  });
  // Streaming sends the not-found UI with a 200 status, so check the content.
  for (const path of [
    "/superadmin",
    "/superadmin/users",
    "/superadmin/versions",
  ]) {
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
