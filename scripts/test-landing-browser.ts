import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const shots = `/private/tmp/pickleballs-launch/${engine}`;
await mkdir(shots, { recursive: true });
const app = "http://localhost:3317";
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  serviceWorkers: "block",
  reducedMotion: "reduce",
});
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", (error) => {
  errors.push(error.message);
  console.error(`Page error at ${page.url()}: ${error.stack}`);
});
async function checkTitle(title: string) {
  await page.waitForFunction((expected) => document.title === expected, title);
  assert.equal(await page.title(), title);
  await page.waitForLoadState("networkidle");
}
async function render(name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width > 768 ? 1000 : 844 });
    assert.ok(
      await page.evaluate(() => {
        const frame = document.querySelector('[data-slot="page-frame"]');
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          frame !== null &&
          frame.scrollWidth <= frame.clientWidth
        );
      }),
      `${name} overflows at ${width}px`,
    );
    const fullHeight = await page
      .locator('[data-slot="page-frame"]')
      .evaluate((node) => node.scrollHeight);
    await page.setViewportSize({ width, height: fullHeight });
    await page.waitForFunction(
      () =>
        Number.parseFloat(
          document.documentElement.style.getPropertyValue(
            "--visual-viewport-height",
          ),
        ) === window.visualViewport?.height,
    );
    await page
      .locator('[data-slot="page-frame"]')
      .evaluate((node) => node.scrollTo(0, 0));
    await page.screenshot({
      path: `${shots}/${name}-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width, height: width > 768 ? 1000 : 844 });
  }
}
try {
  await page.goto(app);
  await page.locator("#landing-title").waitFor();
  await checkTitle("Pickle Balls · Make progress. Together.");
  assert.equal(
    new URL(
      (await page.locator('link[rel="canonical"]').getAttribute("href")) ?? "",
    ).href,
    `${app}/`,
  );
  const social = await page
    .locator('meta[property="og:image"]')
    .getAttribute("content");
  assert.ok(social);
  assert.equal((await context.request.get(social)).status(), 200);
  assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
  await render("landing");
  assert.doesNotMatch(
    await page.locator("main").innerText(),
    /focus timer|24:08/i,
  );
  await page.getByRole("link", { name: "Explore a demo circle" }).click();
  await page.waitForURL(`${app}/demo`);
  await page.getByRole("heading", { name: "Circle feed" }).waitFor();
  await page.goto(app);
  const question = page.getByRole("button", {
    name: "What do I need to get started?",
  });
  await question.focus();
  await page.keyboard.press("Enter");
  assert.equal(await question.getAttribute("aria-expanded"), "true");
  assert.ok(
    await page
      .getByText("Sign in, create a circle, and send your friends an invite.", {
        exact: false,
      })
      .isVisible(),
  );
  await page.keyboard.press("Enter");
  assert.equal(await question.locator("..").getAttribute("open"), null);
  await page
    .getByRole("link", { name: "Start your circle", exact: true })
    .first()
    .click();
  await page.waitForURL(`${app}/sign-up`);
  await page.getByRole("button", { name: "Continue with Discord" }).waitFor();
  await checkTitle("Start your circle · Pickle Balls");
  await render("sign-up");
  assert.ok(
    await page
      .getByRole("button", { name: "Continue with Google" })
      .isVisible(),
  );
  const attempts: string[] = [];
  let release: (() => void) | undefined;
  await page.route("**/api/auth/sign-in/social", async (route) => {
    const data = route.request().postDataJSON();
    attempts.push(data.provider);
    assert.equal(data.callbackURL, "/");
    assert.equal(data.requestSignUp, true);
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ message: `Please retry ${data.provider}.` }),
    });
  });
  for (const provider of ["Google", "Discord"]) {
    await page
      .getByRole("button", { name: `Continue with ${provider}` })
      .click();
    await page
      .getByRole("button", { name: `Opening ${provider}...` })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: `Opening ${provider}...` })
        .isEnabled(),
      false,
    );
    assert.equal(
      await page
        .getByRole("button", {
          name: `Continue with ${provider === "Google" ? "Discord" : "Google"}`,
        })
        .isEnabled(),
      false,
    );
    while (!release) await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    release = undefined;
    await page
      .getByText(`Please retry ${provider.toLowerCase()}.`, { exact: true })
      .waitFor();
    assert.ok(
      await page
        .getByRole("button", { name: `Continue with ${provider}` })
        .isEnabled(),
    );
  }
  assert.deepEqual(attempts, ["google", "discord"]);
  await page.goto(`${app}/sign-in`);
  await page.getByRole("heading", { name: "Sign in to your circle" }).waitFor();
  await checkTitle("Sign in · Pickle Balls");
  await render("sign-in");
  await page.goto(`${app}/sign-in?error=oauth`);
  await page.getByText("Sign-in didn't finish", { exact: true }).waitFor();
  await render("sign-in-error");
  await page.goto(`${app}/privacy`);
  await page
    .getByRole("heading", { name: "Privacy policy", exact: true })
    .waitFor();
  await render("privacy");
  await page.goto(`${app}/join/invalid`);
  await page
    .getByText("This invite is no longer available", { exact: true })
    .waitFor();
  await render("invite-unavailable");
  assert.match(
    (await page.locator('meta[name="robots"]').getAttribute("content")) ?? "",
    /noindex/,
  );
  await page.getByRole("link", { name: "Back to home" }).click();
  await page.waitForURL(`${app}/`);
  await page.locator("#landing-title").waitFor();
  await checkTitle("Pickle Balls · Make progress. Together.");
  const missing = await page.goto(`${app}/missing-page.html`);
  assert.equal(missing?.status(), 404);
  await page
    .getByRole("heading", { name: "This page wandered off." })
    .waitFor();
  await render("not-found");
  await page.getByRole("link", { name: "Back to home", exact: true }).click();
  await page.waitForURL(`${app}/`);
  await page.locator("#landing-title").waitFor();
  await checkTitle("Pickle Balls · Make progress. Together.");
  await page.getByRole("link", { name: "What's new" }).click();
  await checkTitle("Changelog · Pickle Balls");
  await page.getByRole("heading", { name: "Changelog", exact: true }).waitFor();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.screenshot({ path: `${shots}/changelog-${width}.png` });
  }
  // Existing members still get Today, including after the public metadata change.
  await context.request.get("http://localhost:3318/login");
  await page.goto(app);
  await page.locator("#landing-title").waitFor({ state: "detached" });
  await checkTitle("Today · Pickle Balls");
  assert.equal(await page.locator(".landing-page").count(), 0);
  await page.goto(`${app}/changelog`);
  await checkTitle("Changelog · Pickle Balls");
  assert.equal(await page.locator(".app-shell").count(), 0);
  await page.getByRole("link", { name: "Back to home" }).click();
  await checkTitle("Today · Pickle Balls");
  assert.deepEqual(errors, []);
  console.log(
    `${engine}: public routes fit at 320/390/768/1440px; CTA links, keyboard FAQ, Google and Discord initiation/retry, invite error, social image, and member homepage passed. Screenshots: ${shots}`,
  );
} finally {
  await browser.close();
}
