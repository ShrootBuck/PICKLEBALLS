import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchFixtureBrowser } from "./browser-fixture";

// Renders the restored web interface and checks retired pages stay gone.
const output = process.env.PB_SHOTS ?? "/private/tmp/pickleballs-web-restore";
await mkdir(output, { recursive: true });
const app = "http://localhost:3317";
const browser = await launchFixtureBrowser();
const sizes = {
  desktop: { width: 1440, height: 1000 },
  mobile: { width: 390, height: 844 },
};
try {
  for (const [name, viewport] of Object.entries(sizes)) {
    const context = await browser.newContext({
      viewport,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto(app);
    await page.waitForLoadState("networkidle");
    assert.equal(await page.locator("#root").count(), 0, "Expo shell served");
    assert.match(await page.title(), /Make progress\. Together\./);
    await page.screenshot({ path: `${output}/landing-${name}.png` });

    await context.request.get("http://localhost:3318/login");
    for (const [label, path] of [
      ["today", "/"],
      ["feed", "/feed"],
      ["squad", "/squad"],
    ]) {
      await page.goto(`${app}${path}`);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator('a[href="/messages"]').count(), 0);
      assert.equal(await page.locator('a[href="/bucket-list"]').count(), 0);
      await page.screenshot({ path: `${output}/${label}-${name}.png` });
    }
    for (const path of ["/messages", "/bucket-list/example"]) {
      await page.goto(`${app}${path}`);
      assert.equal(new URL(page.url()).pathname, "/", `${path} redirects`);
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`Rendered the ${name} web interface.`);
  }
} finally {
  await browser.close();
}
