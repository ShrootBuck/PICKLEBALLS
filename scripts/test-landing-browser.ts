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
page.on("pageerror", (error) => errors.push(error.message));
async function render(name: string) {
  await page.evaluate(() => document.fonts.ready);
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
  assert.equal(await page.title(), "Pickle Balls · Make progress. Together.");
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
  await page.getByRole("link", { name: "Take a look" }).click();
  await page.waitForURL(`${app}/#how-it-works`);
  const question = page
    .locator("summary")
    .filter({ hasText: "What do I need to get started?" });
  await question.focus();
  await page.keyboard.press("Enter");
  assert.equal(await question.locator("..").getAttribute("open"), "");
  assert.ok(
    await page.getByText("A Discord account.", { exact: false }).isVisible(),
  );
  await page.keyboard.press("Enter");
  assert.equal(await question.locator("..").getAttribute("open"), null);
  await page
    .getByRole("link", { name: "Start your circle", exact: true })
    .first()
    .click();
  await page.waitForURL(`${app}/sign-up`);
  await page.getByRole("button", { name: "Continue with Discord" }).waitFor();
  assert.equal(await page.title(), "Start your circle · Pickle Balls");
  await render("sign-up");
  await page.route("**/api/auth/sign-in/social", async (route) => {
    const data = route.request().postDataJSON();
    assert.equal(data.provider, "discord");
    assert.equal(data.callbackURL, "/");
    assert.equal(data.requestSignUp, true);
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ message: "Please try again." }),
    });
  });
  await page.getByRole("button", { name: "Continue with Discord" }).click();
  await page.getByText("Please try again.", { exact: true }).waitFor();
  assert.ok(
    await page
      .getByRole("button", { name: "Continue with Discord" })
      .isEnabled(),
  );
  await page.goto(`${app}/sign-in`);
  await page.getByRole("heading", { name: "Welcome back." }).waitFor();
  assert.equal(await page.title(), "Sign in · Pickle Balls");
  await render("sign-in");
  await page.goto(`${app}/sign-in?error=oauth`);
  await page.getByText("Access denied.", { exact: true }).waitFor();
  await render("sign-in-error");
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
  // Existing members still get Today, including after the public metadata change.
  await context.request.get("http://localhost:3318/login");
  await page.goto(app);
  await page.locator("#landing-title").waitFor({ state: "detached" });
  assert.equal(await page.title(), "Today · Pickle Balls");
  assert.equal(await page.locator(".landing-page").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    `${engine}: public routes fit at 320/390/768/1440px; CTA links, keyboard FAQ, Discord initiation/retry, invite error, social image, and member homepage passed. Screenshots: ${shots}`,
  );
} finally {
  await browser.close();
}
