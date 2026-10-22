import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { Client } from "pg";
import type { Request as BrowserRequest, Page } from "playwright";
import sharp from "sharp";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const output = `/private/tmp/pb-support/${engine}`;
await mkdir(output, { recursive: true });
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
await db.query('UPDATE "User" SET "discordId" = $1 WHERE id = $2', [
  "1104218586039455774",
  "demo-you",
]);
const browser = await launchFixtureBrowser();
const adminContext = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
const userContext = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
  locale: "en-US",
  timezoneId: "America/Phoenix",
});
const otherContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  serviceWorkers: "block",
});
const admin = await adminContext.newPage();
const user = await userContext.newPage();
const other = await otherContext.newPage();
const errors: string[] = [];
const inFlight = new Map<Page, Set<BrowserRequest>>();
for (const page of [admin, user, other]) {
  page.setDefaultTimeout(30_000);
  const requests = new Set<BrowserRequest>();
  inFlight.set(page, requests);
  page.on("request", (request) => {
    if (/\/api\/(superadmin\/)?support/.test(request.url()))
      requests.add(request);
  });
  page.on("requestfinished", (request) => requests.delete(request));
  page.on("requestfailed", (request) => requests.delete(request));
  page.on("pageerror", (error) =>
    errors.push(`${page.url()}: ${error.message}`),
  );
}
const subject = `Timer feedback ${engine} ${Date.now()}`;
async function settle(page: Page) {
  // WebKit reports native access-control errors if a hard navigation cancels
  // an in-flight fetch. Let the tested invalidations finish before unloading.
  let quiet = 0;
  for (let attempt = 0; attempt < 150; attempt++) {
    await page.waitForTimeout(200);
    quiet = inFlight.get(page)?.size ? 0 : quiet + 1;
    if (quiet === 2) return;
  }
  throw new Error("Support reads did not settle before navigation.");
}
async function capture(page: Page, name: string) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await page.screenshot({
    path: `${output}/${name}.png`,
    caret: "initial",
    animations: "disabled",
  });
}
async function fit(page: typeof user) {
  const result = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    main: document.querySelector("#main")?.clientWidth,
    content: document.querySelector("#main")?.scrollWidth,
  }));
  assert(
    result.document <= result.viewport + 1,
    `Document overflow: ${JSON.stringify(result)}`,
  );
  if (result.main && result.content)
    assert(
      result.content <= result.main + 1,
      `Main overflow: ${JSON.stringify(result)}`,
    );
}
async function post(context: typeof userContext, path: string, body: unknown) {
  const response = await context.request.post(`${origin}${path}`, {
    headers: { origin },
    data: body,
  });
  assert(
    response.ok(),
    `${path}: ${response.status()} ${await response.text()}`,
  );
  return response.json();
}
try {
  // Set the fixture session without visiting unrelated dashboard pages.
  await adminContext.request.get("http://localhost:3318/login", {
    maxRedirects: 0,
  });
  await userContext.request.get("http://localhost:3318/login?user=eddie", {
    maxRedirects: 0,
  });
  await otherContext.request.get("http://localhost:3318/login?user=sam", {
    maxRedirects: 0,
  });
  await admin.goto(`${origin}/superadmin/feedback`);
  await admin.getByRole("heading", { name: "Feedback inbox" }).waitFor();
  // Admin tabs share one frame, even across a cold navigation or a scrolled form.
  const adminNav = admin.getByRole("navigation", {
    name: "Admin console sections",
  });
  for (const width of [1440, 768, 390, 320]) {
    await admin.setViewportSize({ width, height: 1000 });
    await settle(admin);
    const before = await adminNav.boundingBox();
    assert(before);
    const headingBefore = await admin
      .getByRole("heading", { name: "Feedback inbox" })
      .boundingBox();
    assert(headingBefore);
    for (const tab of ["Banners", "Feedback"]) {
      await adminNav.getByRole("link", { name: tab, exact: true }).click();
      await admin
        .getByRole("heading", {
          name: tab === "Feedback" ? "Feedback inbox" : "Banners",
          exact: true,
        })
        .waitFor();
      await settle(admin);
      const after = await adminNav.boundingBox();
      assert(after);
      for (const dimension of ["x", "y", "width", "height"] as const)
        assert(
          Math.abs(before[dimension] - after[dimension]) < 1,
          `Admin navigation shifted at ${width}px: ${dimension}`,
        );
      const headingAfter = await admin
        .locator(".admin-content h1")
        .boundingBox();
      assert(headingAfter);
      assert(
        Math.abs(headingBefore.x - headingAfter.x) < 1,
        `Admin title shifted horizontally at ${width}px`,
      );
      assert(
        Math.abs(headingBefore.y - headingAfter.y) < 1,
        `Admin title shifted vertically at ${width}px`,
      );
      await fit(admin);
      await capture(admin, `admin-${tab.toLowerCase()}-${width}`);
      if (tab === "Banners") {
        await admin.locator(".admin-content").evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        assert(
          await adminNav.isVisible(),
          "Tabs must remain reachable while scrolling banners",
        );
      }
    }
  }
  await admin.setViewportSize({ width: 1440, height: 1000 });
  await user.goto(
    `${origin}/help?new=1&category=BUG&from=%2Fstreaks%3Finvite%3Dsecret`,
  );
  await user.getByLabel("Subject", { exact: true }).fill(subject);
  // Old drafts that opted out must still attach diagnostics after upgrading.
  await user.evaluate(() => {
    const key = Object.keys(sessionStorage).find(
      (key) => key.startsWith("pb:support:") && key.endsWith(":new"),
    );
    if (!key) throw new Error("Support draft missing");
    sessionStorage.setItem(
      key,
      JSON.stringify({
        ...JSON.parse(sessionStorage.getItem(key) || "{}"),
        share: false,
      }),
    );
  });
  await settle(user);
  await user.reload();
  await user.getByLabel("Subject", { exact: true }).waitFor();
  assert.equal(
    await user.locator(".support-new").getByRole("checkbox").count(),
    0,
  );
  await user.getByText("See what's shared", { exact: true }).click();
  for (const width of [320, 390, 768, 1280]) {
    await user.setViewportSize({ width, height: 900 });
    await fit(user);
    await capture(user, `new-details-${width}`);
    await user.locator(".support-new details").scrollIntoViewIfNeeded();
    await capture(user, `new-details-expanded-${width}`);
  }
  await user.setViewportSize({ width: 1200, height: 850 });
  await user
    .getByRole("button", { name: "Report a problem", exact: true })
    .click();
  await user
    .getByLabel("What happened?", { exact: true })
    .fill("My timer stopped when I switched tabs.");
  const png = await sharp({
    create: { width: 480, height: 240, channels: 3, background: "#345442" },
  })
    .png()
    .toBuffer();
  await user.locator('input[type="file"]').setInputFiles({
    name: "timer screenshot.png",
    mimeType: "image/png",
    buffer: png,
  });
  await user
    .getByRole("button", { name: "Remove timer screenshot.png" })
    .waitFor();
  await user.getByRole("button", { name: "Send message", exact: true }).click();
  await user.waitForURL(/\/help\?thread=/);
  const threadId = new URL(user.url()).searchParams.get("thread");
  assert(threadId);
  await user.getByRole("heading", { name: subject, exact: true }).waitFor();
  await user
    .locator(".support-thread")
    .getByText("My timer stopped when I switched tabs.", { exact: true })
    .waitFor();
  await admin
    .locator(".support-list-link")
    .filter({ hasText: subject })
    .waitFor();
  const userState = await (
    await userContext.request.get(`${origin}/api/support/${threadId}`)
  ).json();
  assert.equal(userState.context.page, "/streaks");
  assert.equal(userState.context.viewport, "1200 x 850");
  assert.equal(userState.context.timeZone, "America/Phoenix");
  assert.equal(userState.context.language, "en-US");
  assert.equal(userState.context.displayMode, "Browser");
  assert.equal(userState.context.reducedMotion, "Reduce");
  assert(userState.context.pixelRatio > 0);
  assert.match(userState.context.screen, /^\d+ x \d+$/);
  const attachmentId = userState.messages[0].attachments[0].id;
  assert.equal(
    (
      await otherContext.request.get(`${origin}/api/support/${threadId}`)
    ).status(),
    404,
  );
  assert.equal(
    (
      await otherContext.request.get(
        `${origin}/api/support/attachments/${attachmentId}`,
      )
    ).status(),
    404,
  );
  assert.equal(
    (
      await userContext.request.get(`${origin}/api/superadmin/support`)
    ).status(),
    404,
  );
  const screenshot = await userContext.request.get(
    `${origin}/api/support/attachments/${attachmentId}`,
  );
  assert.equal(screenshot.status(), 200);
  assert.match(screenshot.headers()["cache-control"], /no-store/);
  console.log(
    "Submission, screenshot sanitization/access, diagnostic redaction, and admin authorization passed.",
  );

  await admin
    .locator(".support-list-link")
    .filter({ hasText: subject })
    .click();
  await admin.getByRole("heading", { name: subject, exact: true }).waitFor();
  await admin
    .getByRole("button", { name: "Internal note", exact: true })
    .click();
  await admin
    .getByLabel("Internal note", { exact: true })
    .fill("PRIVATE NOTE: need to reproduce in Safari.");
  await admin.getByRole("button", { name: "Add note", exact: true }).click();
  await admin
    .locator(".support-thread")
    .getByText("PRIVATE NOTE: need to reproduce in Safari.", { exact: true })
    .waitFor();
  assert.equal(
    await user
      .locator(".support-thread")
      .getByText("PRIVATE NOTE: need to reproduce in Safari.", { exact: true })
      .count(),
    0,
  );
  const noteCheck = await (
    await userContext.request.get(`${origin}/api/support/${threadId}`)
  ).text();
  assert(!noteCheck.includes("PRIVATE NOTE"));
  await admin
    .getByRole("button", { name: "Reply to user", exact: true })
    .click();
  assert.equal(
    await admin.getByLabel("Your reply", { exact: true }).inputValue(),
    "",
  );
  await user
    .getByLabel("Your reply", { exact: true })
    .fill("This draft should survive the developer replying.");
  await admin
    .getByLabel("Your reply", { exact: true })
    .fill("Thanks! Can you tell me which browser you used?");
  await admin.getByRole("button", { name: "Send reply", exact: true }).click();
  await user
    .locator(".support-thread")
    .getByText("Thanks! Can you tell me which browser you used?", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    await user.getByLabel("Your reply", { exact: true }).inputValue(),
    "This draft should survive the developer replying.",
  );
  await settle(user);
  await user.reload();
  await user.getByLabel("Your reply", { exact: true }).waitFor();
  assert.equal(
    await user.getByLabel("Your reply", { exact: true }).inputValue(),
    "This draft should survive the developer replying.",
  );

  const message = `Safari on my phone ${engine}`;
  await user.getByLabel("Your reply", { exact: true }).fill(message);
  let dropped = false;
  await user.route(`**/api/support/${threadId}`, async (route) => {
    if (route.request().method() === "POST" && !dropped) {
      dropped = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await user.getByRole("button", { name: "Send reply", exact: true }).click();
  await user.getByRole("alert").waitFor();
  assert.equal(
    await user.getByLabel("Your reply", { exact: true }).inputValue(),
    message,
  );
  await user.getByRole("button", { name: "Send reply", exact: true }).click();
  await user.waitForFunction(
    () =>
      (document.querySelector("textarea") as HTMLTextAreaElement)?.value === "",
  );
  await user.unroute(`**/api/support/${threadId}`);
  const afterRetry = await (
    await userContext.request.get(`${origin}/api/support/${threadId}`)
  ).json();
  assert.equal(
    afterRetry.messages.filter(
      (item: { body: string }) => item.body === message,
    ).length,
    1,
  );
  await admin
    .locator(".support-thread")
    .getByText(message, { exact: true })
    .waitFor();
  await admin.getByRole("button", { name: "Resolve", exact: true }).click();
  await user.getByRole("button", { name: "Reopen", exact: true }).waitFor();
  await user
    .getByLabel("Your reply", { exact: true })
    .fill("It still happens on this device.");
  await user.getByRole("button", { name: "Send reply", exact: true }).click();
  await user.getByRole("button", { name: "Resolve", exact: true }).waitFor();
  console.log(
    "Live replies, private notes, draft recovery, lost-response retry, resolve, and automatic reopen passed.",
  );

  const secondSubject = `Related report ${engine} ${Date.now()}`;
  const second = await post(otherContext, "/api/support", {
    clientId: crypto.randomUUID(),
    subject: secondSubject,
    category: "BUG",
    body: "The same timer problem.",
  });
  await settle(admin);
  await admin.goto(`${origin}/superadmin/feedback`);
  await admin.getByLabel(`Select ${subject}`, { exact: true }).check();
  await admin.getByLabel(`Select ${secondSubject}`, { exact: true }).check();
  await admin
    .getByRole("button", { name: "Reply to 2 selected", exact: true })
    .click();
  await admin
    .getByLabel("Your reply", { exact: true })
    .fill("An update is available. Please try again.");
  await admin
    .getByRole("checkbox", {
      name: "Resolve these conversations after replying",
    })
    .check();
  await admin
    .getByRole("button", { name: "Send to 2 conversations", exact: true })
    .click();
  await user
    .locator(".support-thread")
    .getByText("An update is available. Please try again.", { exact: true })
    .waitFor();
  const secondState = await (
    await otherContext.request.get(`${origin}/api/support/${second.id}`)
  ).json();
  assert.equal(secondState.status, "RESOLVED");
  assert(
    secondState.messages.some(
      (item: { body: string }) =>
        item.body === "An update is available. Please try again.",
    ),
  );
  assert.equal(
    (
      await otherContext.request.get(`${origin}/api/support/${threadId}`)
    ).status(),
    404,
  );
  console.log("Bulk updates delivered into separate private conversations.");

  for (const width of [320, 390, 768, 1280, 1440]) {
    await user.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
    await fit(user);
    await capture(user, `conversation-${width}`);
  }
  await settle(admin);
  await admin.goto(`${origin}/superadmin/feedback?thread=${threadId}`);
  await admin.getByRole("heading", { name: subject, exact: true }).waitFor();
  await admin
    .locator(".support-thread")
    .getByText("An update is available. Please try again.", { exact: true })
    .waitFor();
  await settle(admin);
  await capture(admin, "admin-desktop");
  for (const width of [320, 390, 768]) {
    await admin.setViewportSize({ width, height: 900 });
    await fit(admin);
    await capture(admin, `admin-${width}`);
  }
  await capture(admin, "admin-tablet");
  await admin.setViewportSize({ width: 320, height: 844 });
  await settle(admin);
  await admin.goto(`${origin}/superadmin/feedback`);
  await admin.getByRole("heading", { name: "Feedback inbox" }).waitFor();
  await settle(admin);
  await fit(admin);
  await capture(admin, "admin-inbox-mobile");
  await user.setViewportSize({ width: 390, height: 844 });
  await settle(user);
  await user.goto(`${origin}/help?new=1`);
  await user.getByLabel("Subject", { exact: true }).waitFor();
  await user.waitForFunction(() => {
    const subject = document.querySelector(
      'input[placeholder="A short summary"]',
    ) as HTMLInputElement | null;
    return subject && !subject.disabled;
  });
  assert.equal(
    await user.getByLabel("Subject", { exact: true }).inputValue(),
    "",
  );
  await fit(user);
  await user.screenshot({ path: `${output}/new-message-mobile.png` });
  const guest = await browser.newContext({
    viewport: { width: 320, height: 740 },
  });
  const guestPage = await guest.newPage();
  guestPage.on("pageerror", (error) =>
    errors.push(`${guestPage.url()}: ${error.message}`),
  );
  await guestPage.goto(`${origin}/help`);
  await guestPage
    .getByRole("link", {
      name: "Sign in to send a message and track replies in the app",
      exact: true,
    })
    .waitFor();
  await fit(guestPage);
  await guestPage.screenshot({ path: `${output}/signed-out-mobile.png` });
  await guest.close();
  const newcomerId = `support-browser-${randomUUID()}`;
  const token = randomUUID();
  await db.query(
    `INSERT INTO "User" (id, name, email, "updatedAt") VALUES ($1, 'New member', $2, now())`,
    [newcomerId, `${newcomerId}@example.invalid`],
  );
  await db.query(
    `INSERT INTO "Session" (id, token, "userId", "expiresAt", "updatedAt") VALUES ($1, $2, $3, now() + interval '1 day', now())`,
    [randomUUID(), token, newcomerId],
  );
  const newcomer = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  try {
    const signature = createHmac(
      "sha256",
      fixtureEnvironment.BETTER_AUTH_SECRET,
    )
      .update(token)
      .digest("base64");
    await newcomer.addCookies([
      {
        name: "pickle-balls.session_token",
        value: encodeURIComponent(`${token}.${signature}`),
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    const page = await newcomer.newPage();
    page.on("pageerror", (error) =>
      errors.push(`${page.url()}: ${error.message}`),
    );
    await page.goto(`${origin}/circles`);
    await page
      .getByRole("link", { name: "Help & feedback", exact: true })
      .click();
    await page
      .getByLabel("Subject", { exact: true })
      .fill("Joining my first circle");
    await page
      .getByRole("button", { name: "Ask for help", exact: true })
      .click();
    await page
      .getByLabel("What do you need help with?", { exact: true })
      .fill("Where do I get an invite?");
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await page.waitForURL(/\/help\?thread=/);
    await page
      .getByRole("heading", { name: "Joining my first circle", exact: true })
      .waitFor();
    await fit(page);
    await page.screenshot({ path: `${output}/without-circle-mobile.png` });
  } finally {
    await newcomer.close();
    await db.query('DELETE FROM "User" WHERE id = $1', [newcomerId]);
  }
  assert.equal(errors.length, 0, `Browser errors: ${errors.join("\n")}`);
  console.log(
    `${engine}: phone, tablet, laptop, desktop, guest fallback, support without a circle, and empty new-message draft passed. Screenshots: ${output}`,
  );
} catch (error) {
  await user.screenshot({ path: `${output}/failure-user.png` }).catch(() => {});
  await admin
    .screenshot({ path: `${output}/failure-admin.png` })
    .catch(() => {});
  throw error;
} finally {
  await browser.close();
  await db.end();
}
