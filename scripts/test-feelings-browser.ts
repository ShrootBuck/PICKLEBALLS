// Run against bun run test:fixture. Add --webkit for Safari coverage.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { browseFeelings, feelingPageSize } from "../lib/feelings";
import { launchFixtureBrowser } from "./browser-fixture";

const output = "/private/tmp/pb-feeling-search";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 320 ? 568 : 900 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Wait for the app's initial client fetch before clicking server-rendered controls.
    await Promise.all([
      page.waitForResponse((response) =>
        response.url().endsWith("/api/banners"),
      ),
      page.goto("http://localhost:3318/login"),
    ]);
    await page
      .getByRole("button", {
        name: "Create a task, proof, check-in, streak, or screen-time post",
      })
      .click();
    await page.getByRole("button", { name: /^Check in/ }).click();
    const slider = page.getByRole("slider");
    await slider.focus();
    await slider.press("Home");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    const search = page.getByRole("searchbox", { name: "Search feelings" });
    await search.waitFor();
    const words = page.locator(".mood-word-chip");
    assert.deepEqual(
      await words.allTextContents(),
      browseFeelings(-100)
        .slice(0, feelingPageSize)
        .map(({ word }) => word),
    );
    await page.screenshot({ path: `${output}/${engine}-${width}-default.png` });

    await search.fill("  HAPP  ");
    const happy = page.getByRole("button", { name: "Happy", exact: true });
    await happy.click();
    assert.equal(await happy.getAttribute("aria-pressed"), "true");
    await search.fill("devast");
    await page.getByRole("button", { name: "Devastated", exact: true }).click();
    assert(
      await page
        .getByRole("button", { name: "Remove Happy", exact: true })
        .isVisible(),
    );
    await page.screenshot({ path: `${output}/${engine}-${width}-search.png` });

    await search.fill("zzzzzz");
    assert(
      await page.getByText("No matching feelings", { exact: true }).isVisible(),
    );
    assert.equal(await words.count(), 0);
    await page
      .getByRole("button", { name: "Clear search", exact: true })
      .click();
    assert.equal(await search.inputValue(), "");
    assert.equal(await happy.getAttribute("aria-pressed"), "true");
    await page
      .getByRole("button", { name: "Remove Happy", exact: true })
      .click();
    assert.equal(
      await page
        .getByRole("button", { name: "Remove Happy", exact: true })
        .count(),
      0,
    );

    await page.getByRole("button", { name: "Back", exact: true }).click();
    await slider.focus();
    await slider.press("End");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await search.fill("devast");
    assert.equal(
      await page
        .getByRole("button", { name: "Devastated", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    assert.equal(await search.inputValue(), "devast");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page
      .getByRole("button", {
        name: "Create a task, proof, check-in, streak, or screen-time post",
      })
      .click();
    await page.getByRole("button", { name: /^Check in/ }).click();
    assert.equal(await search.inputValue(), "devast");
    assert(
      await page
        .getByRole("button", { name: "Remove Devastated", exact: true })
        .isVisible(),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      `${engine} ${width}px: default suggestions, cross-mood search, selection, clearing, and draft persistence passed.`,
    );
    await context.close();
  }
} catch (error) {
  for (const context of browser.contexts())
    for (const page of context.pages())
      await page.screenshot({ path: `${output}/${engine}-failure.png` });
  throw error;
} finally {
  await browser.close();
}
