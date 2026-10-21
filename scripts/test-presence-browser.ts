// Run against disposable accounts: bun run test:fixture.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import type { Page } from "playwright";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const app = "http://localhost:3317";
const output = "/private/tmp/pb-presence-previews";
await mkdir(output, { recursive: true });
async function visibility(page: Page, state: "visible" | "hidden") {
  // Headless browsers keep tabs visible; emulate the platform visibility event.
  await page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}
async function status(page: Page, id: string, value: string) {
  await page
    .locator(`[data-presence-user="${id}"][data-presence="${value}"]:visible`)
    .first()
    .waitFor({ timeout: 15_000 });
}
try {
  const contexts = await Promise.all(
    ["you", "eddie", "sam"].map(async (user) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 960 },
        serviceWorkers: "block",
      });
      await context.request.get(`http://localhost:3318/login?user=${user}`, {
        maxRedirects: 0,
      });
      return context;
    }),
  );
  const [you, eddie] = contexts;
  const [page, peer, idlePeer] = await Promise.all(
    contexts.map((context) => context.newPage()),
  );
  const errors: string[] = [];
  for (const tab of [page, peer, idlePeer])
    tab.on("pageerror", (error) => errors.push(error.message));
  const { conversations } = await (
    await you.request.get(`${app}/api/messages`)
  ).json();
  const chat = conversations.find(
    (chat: { person: { id: string } | null }) =>
      chat.person?.id === "demo-eddie",
  );
  assert.ok(chat);
  await page.goto(`${app}/messages?chat=${chat.id}`);
  await peer.goto(`${app}/messages?chat=${chat.id}`);
  await idlePeer.goto(`${app}/messages`);
  for (const tab of [page, peer, idlePeer])
    await tab
      .locator('[data-realtime-connection="live"]')
      .waitFor({ state: "attached" });
  await visibility(idlePeer, "hidden");
  await status(page, "demo-eddie", "online");
  await status(page, "demo-sam", "idle");
  await status(page, "demo-jules", "offline");
  await page.locator('[data-presence-label="online"]').waitFor();
  await visibility(peer, "hidden");
  await status(page, "demo-eddie", "idle");
  await peer
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  await visibility(peer, "visible");
  await status(page, "demo-eddie", "online");

  const second = await eddie.newPage();
  await second.goto(`${app}/messages`);
  await second
    .locator('[data-realtime-connection="live"]')
    .waitFor({ state: "attached" });
  await visibility(peer, "hidden");
  await status(page, "demo-eddie", "online");
  await second.close();
  await status(page, "demo-eddie", "idle");
  await visibility(peer, "visible");
  await status(page, "demo-eddie", "online");
  await page
    .getByRole("textbox", { name: "Message Eddie" })
    .fill("This draft survives reconnecting.");
  await you.setOffline(true);
  await page
    .locator('[data-realtime-connection="offline"]')
    .waitFor({ state: "attached" });
  assert.equal(
    await page.locator("[data-presence-user]").count(),
    0,
    "Unknown presence is not presented as offline",
  );
  await you.setOffline(false);
  await status(page, "demo-eddie", "online");
  await page.waitForLoadState("networkidle");
  assert.equal(
    await page.getByRole("textbox", { name: "Message Eddie" }).inputValue(),
    "This draft survives reconnecting.",
  );
  await page.getByRole("textbox", { name: "Message Eddie" }).fill("");

  for (const name of ["messages", "members", "profile", "feed"]) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
      // Use real in-app navigation so WebKit does not abort pending fetches
      // with a hard document load while the recovery readers are catching up.
      if (width === 1440 && name !== "messages") {
        if (name === "profile") {
          await page
            .locator('a[href^="/members/demo-eddie"]:visible')
            .first()
            .click();
          await page
            .getByRole("heading", { name: "Eddie", exact: true })
            .waitFor();
          await page
            .getByRole("navigation", { name: "Profile sections" })
            .getByRole("link", { name: "Posts", exact: true })
            .click();
        } else {
          const href = name === "members" ? "/squad?view=members" : "/feed";
          await page.locator(`a[href="${href}"]:visible`).first().click();
          await page
            .getByRole("heading", {
              name: name === "members" ? "Members" : "Feed",
              exact: true,
            })
            .waitFor();
        }
      }
      await page
        .locator('[data-realtime-connection="live"]')
        .waitFor({ state: "attached" });
      await status(page, "demo-eddie", "online");
      if (name === "members" || (name === "messages" && width === 1440)) {
        assert.equal(
          await idlePeer.evaluate(() => document.visibilityState),
          "hidden",
        );
        await status(page, "demo-sam", "idle");
      }
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
        `Overflow on ${name} at ${width}`,
      );
      await page.screenshot({ path: `${output}/${name}-${width}.png` });
    }
  }
  // Closing the last tab clears presence after the reconnect grace period.
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.locator('a[href="/messages"]:visible').first().click();
  await page
    .locator(`a[href="/messages?chat=${chat.id}"]:visible`)
    .first()
    .click();
  await peer.close();
  await status(page, "demo-eddie", "offline");
  assert.deepEqual(errors, []);
  console.log(
    `Presence browser checks passed: online/idle/offline, background socket, multiple tabs, unavailable/reconnect, draft preservation, four surfaces at desktop/mobile. PNGs: ${output}`,
  );
} finally {
  await browser.close();
}
