import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const app = "http://localhost:3317";
const prefix = `onboarding-${randomUUID()}`;
const shots = "/private/tmp/pickleballs-onboarding";
await mkdir(shots, { recursive: true });
const users = ["Owner", "Friend", "Other"].map((name, index) => ({
  id: `${prefix}-${index}`,
  name,
}));
const errors: string[] = [];
let circleId: string | undefined;
async function signedIn(index: number) {
  const user = users[index];
  const token = `${prefix}-session-${index}`;
  await db.query(
    'INSERT INTO "User" (id,email,name,"updatedAt") VALUES ($1,$2,$3,now())',
    [user.id, `${user.id}@example.invalid`, user.name],
  );
  await db.query(
    'INSERT INTO "Session" (id,token,"userId","expiresAt","updatedAt") VALUES ($1,$1,$2,now()+interval \'1 day\',now())',
    [token, user.id],
  );
  const signature = createHmac("sha256", fixtureEnvironment.BETTER_AUTH_SECRET)
    .update(token)
    .digest("base64");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    timezoneId: "America/Phoenix",
    serviceWorkers: "block",
  });
  await context.addCookies([
    {
      name: "pickle-balls.session_token",
      value: encodeURIComponent(`${token}.${signature}`),
      url: app,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  return context;
}
const owner = await signedIn(0);
const friend = await signedIn(1);
const other = await signedIn(2);
const guest = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  serviceWorkers: "block",
});
const page = await owner.newPage();
const peer = await friend.newPage();
const preview = await guest.newPage();
for (const tab of [page, peer, preview])
  tab.on("pageerror", (error) => {
    console.error("Browser error", tab.url(), error.message, error.stack);
    errors.push(error.message);
  });
async function render(tab: typeof page, name: string) {
  for (const width of [1440, 390, 320]) {
    await tab.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await tab.screenshot({
      path: `${shots}/${name}-${width}.png`,
      fullPage: true,
      caret: "initial",
      animations: "disabled",
    });
    assert.ok(
      await tab.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `${name} overflow at ${width}`,
    );
  }
}
try {
  await page.goto(`${app}/circles`);
  await page.getByText("Create your group's space", { exact: true }).waitFor();
  await render(page, "owner-start");
  await page.getByRole("button", { name: "New circle", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Circle name", { exact: true })
    .fill("After school crew");
  const created = page.waitForResponse(
    (response) =>
      response.url() === `${app}/api/circles` &&
      response.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Create circle", exact: true })
    .click();
  circleId = (await (await created).json()).id;
  await page.waitForURL(`${app}/admin?welcome=1`);
  await page
    .getByRole("heading", { name: "After school crew is ready" })
    .waitFor();
  await page
    .getByRole("button", { name: "Create group link", exact: true })
    .click();
  const input = page.getByRole("textbox", {
    name: "Group invite link",
    exact: true,
  });
  await input.waitFor();
  const url = await input.inputValue();
  const token = new URL(url).pathname.split("/").at(-1);
  const links = await (
    await owner.request.get(`${app}/api/admin/invite-links`)
  ).json();
  assert.equal(links.length, 1);
  const id = links[0].id;
  // Let the initial dashboard reads settle before explicitly testing a full
  // reload; WebKit reports cancelled in-flight reads as access-control errors.
  await page.waitForLoadState("networkidle");
  await page.reload();
  assert.equal(await input.inputValue(), url, "link survives reloading");
  await render(page, "owner-invite");
  await page.evaluate(() =>
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async () => {},
    }),
  );
  await page
    .getByRole("button", { name: "Copy group link", exact: true })
    .click();
  await page.getByRole("button", { name: "Copied", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Copy group link", exact: true })
    .waitFor();
  await page.evaluate(() =>
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async () => {
        throw new Error("Clipboard blocked");
      },
    }),
  );
  await page
    .getByRole("button", { name: "Copy group link", exact: true })
    .click();
  await page
    .getByText("Link selected. Copy it manually to share.", { exact: true })
    .waitFor();
  assert.ok(
    await input.evaluate(
      (node) =>
        node instanceof HTMLInputElement &&
        node.selectionEnd === node.value.length,
    ),
  );
  await preview.goto(url);
  await preview
    .getByRole("heading", { name: "Join After school crew" })
    .waitFor();
  await render(preview, "guest-invite");
  await preview.goto(`${url}?error=oauth`);
  await preview.getByText("Sign-in didn't finish", { exact: true }).waitFor();
  // Real sign-in initiation carries the token and both return destinations.
  await preview.route("**/api/auth/sign-in/social", async (route) => {
    const data = route.request().postDataJSON();
    assert.equal(data.additionalData.inviteToken, token);
    assert.equal(data.callbackURL, "/?joined=1");
    assert.equal(data.errorCallbackURL, `${new URL(url).pathname}?error=oauth`);
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({
        message: `Please retry ${data.provider} sign-in.`,
      }),
    });
  });
  for (const [provider, label] of [
    ["google", "Continue with Google"],
    ["discord", "Join with Discord"],
  ]) {
    await preview.getByRole("button", { name: label, exact: true }).click();
    await preview
      .getByText(`Please retry ${provider} sign-in.`, { exact: true })
      .waitFor();
  }
  assert.equal(new URL(preview.url()).pathname, new URL(url).pathname);
  const post = (context: typeof owner, path: string, data: object) =>
    context.request.post(`${app}${path}`, { headers: { origin: app }, data });
  assert.equal(
    (await guest.request.get(`${app}/api/admin/invite-links`)).status(),
    401,
  );
  assert.equal(
    (await post(owner, "/api/admin/invite-links", { days: 999 })).status(),
    400,
  );
  assert.equal(
    (
      await owner.request.post(`${app}/api/admin/invite-links`, {
        headers: { origin: "https://evil.invalid" },
        data: { days: 7 },
      })
    ).status(),
    403,
  );
  assert.equal(
    (
      await post(owner, "/api/admin/invite-links", {
        days: 7,
        circleId: "wrong-circle",
      })
    ).status(),
    409,
  );
  await peer.goto(url);
  await peer.getByText("Signed in as Friend.", { exact: true }).waitFor();
  await render(peer, "member-invite");
  await peer
    .getByRole("button", { name: "Join this circle", exact: true })
    .click();
  await peer.waitForURL(`${app}/?joined=1`);
  await peer
    .getByText("You're in After school crew!", { exact: true })
    .waitFor();
  await render(peer, "member-welcome");
  assert.equal(
    await peer.evaluate(async () => (await fetch("/api/notifications")).status),
    200,
  );
  assert.equal(
    (await post(friend, "/api/admin/invite-links", { days: 7 })).status(),
    404,
  );
  assert.equal(
    (await friend.request.get(`${app}/api/admin/invite-links`)).status(),
    404,
  );
  assert.equal(
    (
      await friend.request.delete(`${app}/api/admin/invite-links`, {
        headers: { origin: app },
        data: { id, circleId },
      })
    ).status(),
    404,
  );
  // The owner can manage this circle only, including after switching circles.
  const otherCircle = await (
    await post(other, "/api/circles", {
      name: "Another circle",
      timeZone: "America/Phoenix",
    })
  ).json();
  try {
    assert.equal(
      (
        await other.request.delete(`${app}/api/admin/invite-links`, {
          headers: { origin: app },
          data: { id, circleId: otherCircle.id },
        })
      ).status(),
      404,
    );
  } finally {
    await db.query('DELETE FROM "Circle" WHERE id=$1', [otherCircle.id]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("1 joined", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Revoke link", exact: true }).click();
  await input.waitFor({ state: "detached" });
  assert.equal(
    (await post(other, "/api/circles/join", { token })).status(),
    404,
  );
  await preview.goto(url);
  await preview
    .getByText("This invite is no longer available", { exact: true })
    .waitFor();
  await render(preview, "revoked-invite");
  await peer.goto(url);
  await peer
    .getByRole("button", { name: "Open this circle", exact: true })
    .click();
  await peer.waitForURL(`${app}/`);
  assert.deepEqual(errors, []);
  console.log(
    `Passed owner setup, persistent sharing, member join, OAuth retry context, authorization, revocation, existing-member reopening and responsive layouts. Renders: ${shots}`,
  );
} finally {
  if (circleId) await db.query('DELETE FROM "Circle" WHERE id=$1', [circleId]);
  await db.query('DELETE FROM "User" WHERE id = ANY($1::text[])', [
    users.map((user) => user.id),
  ]);
  await db.end();
  await browser.close();
}
