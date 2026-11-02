import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const app = "http://localhost:3317";
const id = `auth-ui-${randomUUID()}`;
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const shots = `/private/tmp/pickleballs-accounts/${engine}`;
await mkdir(shots, { recursive: true });
await db.query(
  'INSERT INTO "User" (id,email,name,"emailVerified","updatedAt") VALUES ($1,$2,$3,true,now())',
  [id, `${id}@example.invalid`, "Connected Member"],
);
await db.query(
  'INSERT INTO "Session" (id,token,"userId","expiresAt","updatedAt") VALUES ($1,$1,$1,now()+interval \'1 day\',now())',
  [id],
);
await db.query(
  'INSERT INTO "Account" (id,issuer,"accountId","providerId","userId","updatedAt") VALUES ($1,\'https://discord.com\',$1,\'discord\',$1,now())',
  [id],
);
await db.query(
  'INSERT INTO "Membership" ("userId","circleId",role) VALUES ($1,\'demo-circle\',\'MEMBER\')',
  [id],
);
const signature = createHmac("sha256", fixtureEnvironment.BETTER_AUTH_SECRET)
  .update(id)
  .digest("base64");
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
await context.addCookies([
  {
    name: "pickle-balls.session_token",
    value: encodeURIComponent(`${id}.${signature}`),
    url: app,
    httpOnly: true,
    sameSite: "Lax",
  },
  { name: "pb_active_circle", value: "demo-circle", url: app },
]);
const page = await context.newPage();
const errors: string[] = [];
const browserDiagnostics: string[] = [];
let signingOut = false;
page.on("pageerror", (error) => {
  // WebKit reports the session re-fetch canceled by sign-out's hard navigation
  // as a native access-control error. Keep this one known navigation diagnostic
  // separate; verify the new page's real session response below.
  if (
    engine === "webkit" &&
    signingOut &&
    error.message ===
      "/localhost:3317/api/auth/get-session due to access control checks."
  ) {
    browserDiagnostics.push(error.message);
    return;
  }
  errors.push(error.message);
  console.error(`Page error at ${page.url()}: ${error.stack}`);
});
async function render(name: string) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    if (name.startsWith("settings")) {
      const mainHeight = await page
        .locator("#main")
        .evaluate((node) => node.scrollHeight);
      await page.setViewportSize({ width, height: mainHeight + 500 });
      await page.locator("#main").evaluate((node) => node.scrollTo(0, 0));
    }
    await page.screenshot({
      path: `${shots}/${name}-${width}.png`,
      animations: "disabled",
      fullPage: true,
    });
    if (name.startsWith("settings")) {
      await page.locator("#account").screenshot({
        path: `${shots}/${name}-account-${width}.png`,
        animations: "disabled",
      });
    }
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
}
try {
  await page.goto(`${app}/settings#account`);
  await page
    .getByRole("button", { name: "Discord connected", exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Discord connected", exact: true })
      .isEnabled(),
    false,
  );
  await page
    .getByRole("heading", { name: "Sign-in methods", exact: true })
    .scrollIntoViewIfNeeded();
  await render("settings");
  let attempt = 0;
  await page.route("**/api/auth/link-social", async (route) => {
    const data = route.request().postDataJSON();
    assert.equal(data.provider, "google");
    assert.equal(data.callbackURL, "/settings?account=connected#account");
    assert.equal(data.errorCallbackURL, "/settings?account=error#account");
    attempt++;
    await route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({
        code: "SESSION_NOT_FRESH",
        message: "Sign in again before connecting another sign-in method.",
      }),
    });
  });
  await page
    .getByRole("button", { name: "Connect Google", exact: true })
    .click();
  await page
    .getByText("Sign in again before connecting another sign-in method.", {
      exact: true,
    })
    .waitFor();
  assert.equal(attempt, 1);
  assert.ok(
    await page
      .getByRole("button", { name: "Connect Google", exact: true })
      .isEnabled(),
  );
  await render("settings-reauthenticate");
  await page.unroute("**/api/auth/link-social");
  await page.waitForLoadState("networkidle");
  // Exercise the actual server endpoint with the authenticated browser cookies.
  const response = await context.request.post(`${app}/api/auth/link-social`, {
    headers: { origin: app },
    data: { provider: "google", callbackURL: "/settings#account" },
  });
  assert.equal(response.status(), 200);
  const target = new URL((await response.json()).url);
  assert.equal(target.hostname, "accounts.google.com");
  assert.equal(
    target.searchParams.get("redirect_uri"),
    `${app}/api/auth/callback/google`,
  );
  assert.ok(target.searchParams.get("state"));
  const crossOrigin = await context.request.post(
    `${app}/api/auth/link-social`,
    {
      headers: { origin: "https://untrusted.invalid" },
      data: { provider: "google" },
    },
  );
  assert.equal(crossOrigin.status(), 403);
  await db.query(
    'UPDATE "Session" SET "createdAt"=now()-interval \'11 minutes\' WHERE id=$1',
    [id],
  );
  const stale = await context.request.post(`${app}/api/auth/link-social`, {
    headers: { origin: app },
    data: { provider: "google" },
  });
  assert.equal(stale.status(), 403);
  assert.equal((await stale.json()).code, "SESSION_NOT_FRESH");
  await db.query(
    'INSERT INTO "Account" (id,issuer,"accountId","providerId","userId","updatedAt") VALUES ($1,\'https://accounts.google.com\',$1,\'google\',$2,now())',
    [`${id}-google`, id],
  );
  // Chromium treats goto with the current hash URL as a same-document move.
  // Reload to read the fixture account added directly to the database.
  await page.reload();
  await page
    .getByRole("button", { name: "Google connected", exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Google connected", exact: true })
      .isEnabled(),
    false,
  );
  await page
    .getByRole("heading", { name: "Sign-in methods", exact: true })
    .scrollIntoViewIfNeeded();
  await render("settings-both-connected");
  await page.waitForLoadState("networkidle");
  await page.goto(
    `${app}/circles?account=error&error=account_already_linked_to_different_user`,
  );
  await page.getByRole("dialog").waitFor();
  await page
    .getByText("That login belongs to another Pickle Balls account.", {
      exact: false,
    })
    .waitFor();
  await render("circles-connection-error");
  await page.waitForLoadState("networkidle");
  signingOut = true;
  await page
    .getByRole("button", { name: "Sign in again", exact: true })
    .click();
  await page.waitForURL(`${app}/sign-in`);
  await page
    .getByRole("button", { name: "Continue with Google", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Continue with Discord", exact: true })
    .waitFor();
  assert.equal(
    (await db.query('SELECT id FROM "Session" WHERE id=$1', [id])).rowCount,
    0,
  );
  const signedOutSession = await context.request.get(
    `${app}/api/auth/get-session`,
  );
  assert.equal(signedOutSession.status(), 200);
  assert.equal(await signedOutSession.json(), null);
  assert.deepEqual(errors, []);
  if (browserDiagnostics.length) console.log({ browserDiagnostics });
  console.log(
    `${engine}: connected-account settings, actual Google authorization initiation, stale-session/origin rejection, collision error, and provider-neutral reauthentication passed. Screenshots: ${shots}`,
  );
} finally {
  await browser.close();
  await db.query('DELETE FROM "User" WHERE id=$1', [id]);
  await db.end();
}
