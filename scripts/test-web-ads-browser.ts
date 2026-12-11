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
      if (format !== "native") {
        const bannerBody = frame.contentFrame().locator("body");
        assert(
          await bannerBody.evaluate(() => {
            const descriptor = Object.getOwnPropertyDescriptor(
              window,
              "atOptions",
            );
            return (
              descriptor?.configurable === true &&
              Reflect.deleteProperty(window, "atOptions")
            );
          }),
          "the banner loader must be able to consume and delete its configuration",
        );
      }
      assert(
        await frame
          .contentFrame()
          .locator("body")
          .evaluate(() => {
            if (
              typeof document.cookie !== "string" ||
              location.origin === "http://localhost:3317"
            )
              return false;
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
    const posts = page.locator(".feed-stream > .social-post");
    const count = await posts.count();
    assert(count >= 2);
    assert.equal(await slot.count(), count);
    assert(
      await posts.evaluateAll((nodes) =>
        nodes.every((post) =>
          post.nextElementSibling?.matches("[data-web-ad]"),
        ),
      ),
    );
    if (device === "desktop") {
      // An unfilled provider iframe has real dimensions even when it is empty.
      await page.route("**/fixture-ad.js", (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: 'const emptyFrame = document.createElement("iframe"); emptyFrame.height = "250"; document.body.append(emptyFrame);',
        }),
      );
      await page.goto(`${origin}/changelog`);
      const emptySlot = slot.first();
      const wrapper = emptySlot.locator("iframe");
      await wrapper.contentFrame().locator("body > iframe").waitFor();
      await wrapper.waitFor({ state: "detached", timeout: 20000 });
      assert.equal(await emptySlot.innerText(), "");
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${device}: verified native and rectangle feed slots, responsive public banners and iframe isolation`,
    );
  }
} finally {
  await browser.close();
}
