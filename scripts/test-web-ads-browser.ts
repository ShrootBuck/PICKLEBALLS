// Exercises the real frame, headers and placement code with local sample creatives.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const browser = await launchFixtureBrowser();
const output = "/private/tmp/pickleballs-web-ads";
await mkdir(output, { recursive: true });
try {
  for (const [device, width] of [
    ["desktop", 1440],
    ["mobile", 390],
  ] as const) {
    const page = await browser.newPage({
      viewport: { width, height: device === "mobile" ? 844 : 960 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const slot = page.locator("[data-web-ad]");
    async function render(index: number, format: string, name: string) {
      const target = slot.nth(index);
      await target.evaluate((node) => node.scrollIntoView({ block: "center" }));
      const frame = target.locator(`iframe[src$="unit=${format}"]`);
      await frame.waitFor();
      await target.getByText("Advertisement", { exact: true }).waitFor();
      assert(
        await frame
          .contentFrame()
          .locator("body")
          .evaluate(() => {
            try {
              void window.parent.document.body;
              return false;
            } catch {
              return true;
            }
          }),
        "frame must be isolated from the app",
      );
      assert(
        await target.evaluate((node) => node.scrollWidth <= node.clientWidth),
      );
      await target.evaluate((node) => node.scrollIntoView({ block: "center" }));
      const slotBounds = await target.boundingBox();
      const adBounds = await frame.boundingBox();
      assert(slotBounds && adBounds);
      assert(
        Math.abs(
          slotBounds.x + slotBounds.width / 2 - adBounds.x - adBounds.width / 2,
        ) <= 1,
        "ad must be centered",
      );
      await page.screenshot({
        path: `${output}/${device}-${name}.png`,
        animations: "disabled",
      });
    }
    await page.goto(origin);
    await render(0, device === "mobile" ? "mobile" : "leaderboard", "homepage");
    await page.goto(`${origin}/changelog`);
    await render(
      0,
      device === "mobile" ? "mobile" : "leaderboard",
      "changelog",
    );
    await page.goto("http://localhost:3318/login");
    await page.goto(`${origin}/feed`);
    await render(0, "native", "feed-native");
    await render(1, "rectangle", "feed-rectangle");
    const counts = await slot.evaluateAll((nodes) =>
      nodes.slice(0, 2).map((node) => {
        let posts = 0;
        for (
          let prev = node.previousElementSibling;
          prev;
          prev = prev.previousElementSibling
        ) {
          if (prev.matches(".social-post")) posts++;
        }
        return posts;
      }),
    );
    assert.deepEqual(counts, [2, 6]);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${device}: verified native and rectangle feed slots, responsive public banners and iframe isolation`,
    );
  }
} finally {
  await browser.close();
}
