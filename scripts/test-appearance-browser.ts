// Run against bun run test:fixture. Saves only to a disposable account.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const output = process.env.PB_SCREENSHOT_DIR ?? "/private/tmp/pb-appearance";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
  reducedMotion: "no-preference",
  serviceWorkers: "block",
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
let original: string | null = null;
let savingColor: string | null = null;
const appearance = page.locator("#appearance");
const rainbow = appearance.getByRole("button", { name: "Rainbow mode" });

async function save(action: () => Promise<void>, color: string) {
  savingColor = color;
  const response = page.waitForResponse(
    (result) =>
      result.url() === `${origin}/api/settings/appearance` &&
      result.request().method() === "PUT",
  );
  await action();
  const result = await response;
  assert.equal(result.status(), 200, await result.text());
  assert.equal((await result.json()).appearance.primaryColor, color);
  await page.waitForFunction(
    (color) =>
      document.documentElement.dataset.primaryColor === color &&
      !document.querySelector("#appearance button:disabled"),
    color,
  );
  savingColor = null;
}

async function sample(time: number) {
  await page.waitForFunction(
    () => document.documentElement.getAnimations().length > 0,
  );
  return page.evaluate(async (time) => {
    const root = document.documentElement;
    const animation = root.getAnimations()[0];
    if (!animation) {
      throw new Error(
        `Rainbow animation is missing: ${JSON.stringify({
          color: root.dataset.primaryColor,
          animation: getComputedStyle(root).animation,
          motion: matchMedia("(prefers-reduced-motion: no-preference)").matches,
        })}`,
      );
    }
    animation.pause();
    animation.currentTime = time;
    await new Promise(requestAnimationFrame);
    // Seeking the accent can start a button's own short color transition.
    // Finish that transition before comparing the rendered color.
    for (const transition of root.getAnimations({ subtree: true })) {
      if (transition instanceof CSSTransition) transition.finish();
    }
    await new Promise(requestAnimationFrame);
    const style = getComputedStyle(root);
    const button = document.getElementById("rainbow-mode");
    const swatch = document.querySelector(
      '#appearance [data-primary-color="blue"]',
    );
    if (!button || !swatch) throw new Error("Appearance controls are missing");
    const toggle = getComputedStyle(button);
    return {
      duration: animation.effect?.getTiming().duration,
      primary: style.getPropertyValue("--primary"),
      ring: style.getPropertyValue("--ring"),
      sidebar: style.getPropertyValue("--sidebar-primary"),
      button: toggle.backgroundColor,
      surface: style.getPropertyValue("--background"),
      blueSwatch: getComputedStyle(swatch).backgroundColor,
    };
  }, time);
}

try {
  const login = await context.request.get(
    "http://localhost:3318/login?user=sam",
    {
      maxRedirects: 0,
    },
  );
  assert.equal(login.status(), 302, "Fixture sign-in failed");
  await page.goto(`${origin}/settings#appearance`);
  await rainbow.waitFor();
  await page
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  original = await page.locator("html").getAttribute("data-primary-color");
  const solid = original === "red" ? "cyan" : "red";
  const solidLabel = solid === "red" ? "Red" : "Cyan";
  await save(
    () =>
      appearance.getByRole("button", { name: solidLabel, exact: true }).click(),
    solid,
  );
  await save(() => rainbow.press("Space"), "rainbow");
  assert.equal(await rainbow.getAttribute("aria-pressed"), "true");
  assert.equal(
    await appearance
      .locator('[data-slot="toggle-group-item"][aria-pressed="true"]')
      .count(),
    0,
  );

  const start = await sample(0);
  const midpoint = await sample(3000);
  const next = await sample(6000);
  assert.equal(start.duration, 90_000);
  assert.notEqual(midpoint.primary, start.primary, "Color must interpolate");
  assert.notEqual(
    midpoint.primary,
    next.primary,
    "Color must not jump to the next preset",
  );
  assert.notEqual(
    start.button,
    next.button,
    "Buttons must follow the animation",
  );
  for (const frame of [start, midpoint, next, await sample(54_000)]) {
    assert.equal(frame.ring, frame.primary);
    assert.equal(frame.sidebar, frame.primary);
    assert.equal(frame.surface, start.surface);
    assert.equal(frame.blueSwatch, "rgb(156, 185, 255)");
  }
  assert.equal(
    (await sample(90_000)).primary,
    start.primary,
    "Loop must close smoothly",
  );
  console.log(
    "90-second animation interpolates colors, updates shared accents, and preserves surfaces and swatches.",
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(
    () => document.documentElement.getAnimations().length === 0,
  );
  await appearance
    .getByText("Animation pauses while reduced motion is on.", { exact: true })
    .waitFor();
  assert.equal(await rainbow.getAttribute("aria-pressed"), "true");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await sample(3000);
  await save(() => rainbow.click(), solid);
  await page.waitForFunction(
    () => document.documentElement.getAnimations().length === 0,
  );
  console.log(
    "Reduced motion pauses the cycle; switching off restores the previous solid color.",
  );

  await page.route("**/api/settings/appearance", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await rainbow.click();
  await appearance.getByRole("alert").waitFor();
  assert.equal(await rainbow.getAttribute("aria-pressed"), "false");
  assert.equal(
    await page.locator("html").getAttribute("data-primary-color"),
    solid,
  );
  await page.unroute("**/api/settings/appearance");
  await save(() => rainbow.click(), "rainbow");
  // WebKit reports cancelled background reads as access-control errors.
  await page.waitForLoadState("networkidle");
  await page.reload();
  await rainbow.waitFor();
  assert.equal(await rainbow.getAttribute("aria-pressed"), "true");
  assert.equal(
    await page.locator("html").getAttribute("data-primary-color"),
    "rainbow",
  );
  await sample(24_000);
  console.log("Failed saves roll back; saved Rainbow mode survives a reload.");

  for (const viewport of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 390, height: 1000 },
    { name: "narrow", width: 320, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await appearance.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const clipped = await appearance
      .locator("button")
      .evaluateAll((buttons) =>
        buttons
          .filter((button) => button.scrollWidth > button.clientWidth + 1)
          .map((button) => button.textContent),
      );
    assert.deepEqual(clipped, [], `${viewport.name} has clipped controls`);
    if (viewport.name !== "narrow") {
      await appearance.screenshot({
        path: `${output}/rainbow-${viewport.name}.png`,
      });
    }
  }
  await save(
    () => appearance.getByRole("button", { name: "Blue", exact: true }).click(),
    "blue",
  );
  assert.equal(await rainbow.getAttribute("aria-pressed"), "false");
  assert.deepEqual(errors, [], "Unexpected browser errors");
  console.log(`Appearance browser checks passed. Screenshots: ${output}`);
} catch (error) {
  console.error(
    "Failed at",
    page.url(),
    "Saving:",
    savingColor,
    "Browser errors:",
    errors,
  );
  throw error;
} finally {
  try {
    if (original) {
      await context.request.put(`${origin}/api/settings/appearance`, {
        headers: { Origin: origin },
        data: { primaryColor: original },
      });
    }
  } finally {
    await context.close();
    await browser.close();
  }
}
