import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { Client } from "pg";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const id = `renewal-${randomUUID()}`;
const token = `${id}-token`;
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const browser = await launchFixtureBrowser();
try {
  await db.query(
    'INSERT INTO "User" (id,email,name,"updatedAt") VALUES ($1,$2,$3,now())',
    [id, `${id}@example.invalid`, "Renewal test"],
  );
  await db.query(
    'INSERT INTO "Session" (id,token,"userId","expiresAt","createdAt","updatedAt") VALUES ($1,$2,$1,now()+interval \'1 day\',now()-interval \'2 days\',now()-interval \'2 days\')',
    [id, token],
  );
  const initial = (
    await db.query('SELECT "createdAt" FROM "Session" WHERE id=$1', [id])
  ).rows[0];
  const context = await browser.newContext({ serviceWorkers: "block" });
  const signature = createHmac("sha256", fixtureEnvironment.BETTER_AUTH_SECRET)
    .update(token)
    .digest("base64");
  await context.addCookies([
    {
      name: "pickle-balls.session_token",
      value: encodeURIComponent(`${token}.${signature}`),
      url: app,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = await context.newPage();
  const renewal = page.waitForResponse(
    (response) =>
      response.url() === `${app}/api/auth/get-session` &&
      response.request().method() === "POST",
  );
  await page.goto(`${app}/circles`);
  const response = await renewal;
  assert.equal(response.status(), 200, await response.text());
  assert.match(
    response.request().headers()["content-type"] ?? "",
    /application\/json/,
  );
  const renewed = (
    await db.query(
      'SELECT "expiresAt", "createdAt" FROM "Session" WHERE id=$1',
      [id],
    )
  ).rows[0];
  assert.ok(renewed.expiresAt.getTime() > Date.now() + 364 * 86400000);
  assert.equal(
    renewed.createdAt.getTime(),
    initial.createdAt.getTime(),
    "Renewal must preserve login age",
  );
  const cookie = (await context.cookies()).find(
    (item) => item.name === "pickle-balls.session_token",
  );
  assert.ok(
    cookie?.httpOnly && cookie.expires > Date.now() / 1000 + 364 * 86400,
    "The browser must receive the extended cookie",
  );
  const rejected = await context.request.post(`${app}/api/auth/get-session`, {
    headers: { origin: "https://untrusted.example" },
    data: {},
  });
  assert.equal(rejected.status(), 403, "Origin checks still apply");
  console.log(
    "Real Next HTTP session renewal passed: JSON request, 365-day database and HttpOnly cookie renewal, original login age, and cross-origin rejection.",
  );
} finally {
  await browser.close();
  await db.query('DELETE FROM "User" WHERE id=$1', [id]);
  await db.end();
}
