import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const app = "http://localhost:3317";
const output = "/private/tmp/pb-emoji-reactions";
await mkdir(output, { recursive: true });
try {
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  desktop.setDefaultTimeout(20000);
  mobile.setDefaultTimeout(20000);
  const page = await desktop.newPage();
  const phone = await mobile.newPage();
  const errors: string[] = [];
  const browserDiagnostics: string[] = [];
  for (const tab of [page, phone])
    tab.on("pageerror", (error) => {
      // WebKit exposes canceled local fetches during hard navigations and
      // deferred ResizeObserver delivery as page errors. Report these native
      // diagnostics separately; all interaction and geometry assertions still
      // run, and JavaScript exceptions remain fatal.
      if (
        process.argv.includes("--webkit") &&
        (/^\/localhost:3317\/api\/messages(?:\?[^ ]*)? due to access control checks\.$/.test(
          error.message,
        ) ||
          error.message ===
            "ResizeObserver loop completed with undelivered notifications.")
      )
        browserDiagnostics.push(error.message);
      else errors.push(error.message);
    });
  await page.goto("http://localhost:3318/login");
  await phone.goto("http://localhost:3318/login?user=eddie");
  // WebKit reports access-control errors when navigation cancels a fetch.
  await Promise.all([
    page.waitForLoadState("networkidle"),
    phone.waitForLoadState("networkidle"),
  ]);
  const inbox = await (await desktop.request.get(`${app}/api/messages`)).json();
  const id = inbox.conversations.find(
    (chat: { id: string; person?: { id: string } }) =>
      chat.person?.id === "demo-eddie",
  )?.id;
  assert.ok(id);
  await page.goto(`${app}/messages?chat=${id}`);
  const body = `Movie night after the physics test? ${randomUUID().slice(0, 8)}`;
  await page.getByRole("textbox", { name: "Message Eddie" }).fill(body);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  const row = page
    .locator('[data-message-id]:not([data-message-id^="pending-"])')
    .filter({ hasText: body });
  await row.waitFor();
  const messageId = await row.getAttribute("data-message-id");
  assert.ok(messageId);
  await row.getByRole("button", { name: "React to message" }).click();
  await page.getByRole("button", { name: "More emojis", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search emojis" });
  await search.waitFor();
  await page.locator("[frimousse-emoji]:visible").first().waitFor();
  assert.equal(
    await search.evaluate((el) => el === document.activeElement),
    true,
  );
  await page.screenshot({ path: `${output}/desktop.png` });
  await search.fill("otter");
  await page.getByRole("gridcell", { name: "otter", exact: true }).waitFor();
  await search.press("ArrowDown");
  await search.press("Enter");
  await row
    .getByRole("button", { name: "🦦 reaction, remove yours", exact: true })
    .waitFor();
  await page.waitForLoadState("networkidle");
  await page.reload();
  await row
    .getByRole("button", { name: "🦦 reaction, remove yours", exact: true })
    .waitFor();

  await phone.goto(`${app}/messages?chat=${id}`);
  const phoneRow = phone.locator(`[data-message-id="${messageId}"]`);
  await phoneRow
    .getByRole("button", { name: "🦦 reaction, react", exact: true })
    .waitFor();
  // Touch users open the same menu by holding the message bubble.
  await phoneRow.locator(".dm-bubble").dispatchEvent("pointerdown", {
    pointerType: "touch",
    clientX: 100,
    clientY: 300,
  });
  await phone.waitForTimeout(500);
  await phoneRow
    .locator(".dm-bubble")
    .dispatchEvent("pointerup", { pointerType: "touch" });
  await phone.getByRole("button", { name: "More emojis", exact: true }).click();
  const phoneSearch = phone.getByRole("searchbox", { name: "Search emojis" });
  await phoneSearch.waitFor();
  await phone.locator("[frimousse-emoji]:visible").first().waitFor();
  const bounds = await phone.locator(".dm-menu").boundingBox();
  assert.ok(
    bounds &&
      bounds.x >= 0 &&
      bounds.x + bounds.width <= 390 &&
      bounds.y >= 0 &&
      bounds.y + bounds.height <= 844,
  );
  await phone.screenshot({ path: `${output}/mobile.png` });
  await phoneSearch.fill("thumbs up");
  await phone.locator("[frimousse-skin-tone-selector]").click();
  await phone
    .getByRole("gridcell", { name: "thumbs up", exact: true })
    .filter({ hasText: "👍🏻" })
    .waitFor();
  await phone.getByRole("gridcell", { name: "thumbs up", exact: true }).click();
  await row
    .getByRole("button", { name: "👍🏻 reaction, react", exact: true })
    .waitFor({ timeout: 15000 });

  await row.getByRole("button", { name: "React to message" }).click();
  await page.getByRole("button", { name: "More emojis", exact: true }).click();
  await search.fill("zzzznonexistent");
  await page
    .getByText("No emojis found. Try another search.", { exact: true })
    .waitFor();
  await search.fill("👩🏽‍❤️‍💋‍👨🏻");
  await page
    .getByRole("button", { name: "React 👩🏽‍❤️‍💋‍👨🏻", exact: true })
    .click();
  await row
    .getByRole("button", {
      name: "👩🏽‍❤️‍💋‍👨🏻 reaction, remove yours",
      exact: true,
    })
    .click();
  await row
    .getByRole("button", { name: /👩🏽‍❤️‍💋‍👨🏻 reaction/ })
    .waitFor({ state: "hidden" });
  await row.getByRole("button", { name: "React to message" }).click();
  await page.getByRole("button", { name: "React 🔥", exact: true }).click();
  await row
    .getByRole("button", { name: "🔥 reaction, remove yours", exact: true })
    .waitFor();
  const invalid = await desktop.request.put(
    `${app}/api/messages/${id}/${messageId}`,
    {
      headers: { origin: app },
      data: { emoji: "🔥🔥" },
    },
  );
  assert.equal(invalid.status(), 400);
  assert.deepEqual(errors, []);
  if (browserDiagnostics.length)
    console.warn("WebKit browser diagnostics:", browserDiagnostics);
  console.log(
    `Reaction search, keyboard selection, touch menu, skin tones, pasted sequences, realtime, persistence, removal, quick reactions, and validation passed. Renders: ${output}`,
  );
} finally {
  await browser.close();
}
