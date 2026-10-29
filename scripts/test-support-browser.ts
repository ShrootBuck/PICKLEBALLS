import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import type { Page } from "playwright";
import { launchFixtureBrowser } from "./browser-fixture";

const output = "/private/tmp/pb-branded-support";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
let inspectedPage: Page | null = null;
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
type Fixture = {
  calls: { method: string; ticketId?: string; text?: string }[];
  commitThenFail: boolean;
  failSend: boolean;
  delaySend: number;
  addReply: (text: string) => void;
  setUnavailable: (value: boolean) => void;
};
declare global {
  interface Window {
    supportFixture: Fixture;
  }
}
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.request.get("http://localhost:3318/login");
  const page = await context.newPage();
  inspectedPage = page;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    assert(
      !request.url().includes("posthog.com") &&
        !request.url().includes("/ingest/"),
      "Fixture must not contact PostHog",
    );
  });
  page.setDefaultTimeout(20_000);
  await page.goto("http://localhost:3317/help");
  await page
    .getByRole("button", { name: "Contact support", exact: true })
    .click();
  const panel = page.getByRole("dialog");
  await panel.getByText("Your conversations", { exact: true }).waitFor();
  await panel.getByText("2 new", { exact: true }).waitFor();
  await page.screenshot({
    path: `${output}/${engine}-desktop-history.png`,
    animations: "disabled",
  });
  await panel
    .getByRole("button", { name: /And if anything gets stuck/ })
    .click();
  await panel.getByText("Both work!", { exact: false }).waitFor();
  await page.screenshot({
    path: `${output}/${engine}-desktop-chat.png`,
    animations: "disabled",
  });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
    storageState: await context.storageState(),
  });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto("http://localhost:3317/help");
  await mobilePage
    .getByRole("button", { name: "Contact support", exact: true })
    .click();
  const mobilePanel = mobilePage.getByRole("dialog");
  await mobilePanel
    .getByRole("button", { name: /And if anything gets stuck/ })
    .click();
  await mobilePanel.getByText("Both work!", { exact: false }).waitFor();
  await mobilePage.screenshot({
    path: `${output}/${engine}-mobile-chat.png`,
    animations: "disabled",
  });
  await mobile.close();
  const draft = page.getByLabel("Message to support", { exact: true });
  await draft.fill("Keep this draft while I check my task.");
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await page.waitForFunction(() =>
    document.activeElement
      ?.getAttribute("aria-label")
      ?.startsWith("Open support"),
  );
  await page.getByRole("button", { name: /^Open support/ }).click();
  assert.equal(
    await draft.inputValue(),
    "Keep this draft while I check my task.",
  );
  await page.evaluate(() => {
    window.supportFixture.delaySend = 300;
  });
  await panel
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  assert(
    await panel
      .getByRole("button", { name: "Send message", exact: true })
      .isDisabled(),
  );
  await panel
    .getByText("Keep this draft while I check my task.", { exact: true })
    .waitFor();
  assert.equal(
    await page.evaluate(
      () =>
        window.supportFixture.calls.filter((c) => c.method === "send").length,
    ),
    1,
  );
  assert.equal(
    await page.evaluate(
      () =>
        window.supportFixture.calls.find((c) => c.method === "send")?.ticketId,
    ),
    "proof-question",
  );

  await page.evaluate(() => {
    window.supportFixture.commitThenFail = true;
    window.supportFixture.delaySend = 0;
  });
  await draft.fill("A reply whose response gets lost.");
  await panel
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  await panel
    .getByText("A reply whose response gets lost.", { exact: true })
    .waitFor();
  assert.equal(await draft.inputValue(), "");
  assert.equal(
    await page.evaluate(
      () =>
        window.supportFixture.calls.filter(
          (c) =>
            c.method === "send" &&
            c.text === "A reply whose response gets lost.",
        ).length,
    ),
    1,
  );

  await page.evaluate(() => {
    window.supportFixture.failSend = true;
  });
  await draft.fill("A draft to retry after going offline.");
  await panel
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Check delivery", exact: true })
    .waitFor();
  assert.equal(
    await draft.inputValue(),
    "A draft to retry after going offline.",
  );
  await panel
    .getByRole("button", { name: "Check delivery", exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Message missing? Keep editing", exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  await panel
    .getByText("A draft to retry after going offline.", { exact: true })
    .waitFor();

  await panel.getByRole("button", { name: "Close", exact: true }).click();
  const readsBefore = await page.evaluate(
    () => window.supportFixture.calls.filter((c) => c.method === "read").length,
  );
  await page.evaluate(() => {
    window.supportFixture.addReply("One more thing: you're all set.");
    window.dispatchEvent(new Event("online"));
  });
  await page
    .getByRole("button", {
      name: "Open support, 1 unread replies",
      exact: true,
    })
    .waitFor();
  assert.equal(
    await page.evaluate(
      () =>
        window.supportFixture.calls.filter((c) => c.method === "read").length,
    ),
    readsBefore,
  );
  await page.getByRole("button", { name: /^Open support/ }).click();
  await panel
    .getByText("One more thing: you're all set.", { exact: true })
    .waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: `${output}/${engine}-mobile-replies.png`,
    animations: "disabled",
  });
  assert(
    await panel
      .getByRole("button", { name: "Send message", exact: true })
      .isVisible(),
  );
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(width <= 390, `Mobile document overflowed: ${width}`);
  await page.setViewportSize({ width: 390, height: 420 });
  await draft.fill("Keyboard stays usable.");
  const sendBox = await panel
    .getByRole("button", { name: "Send message", exact: true })
    .boundingBox();
  assert(
    sendBox && sendBox.y + sendBox.height <= 420,
    "Composer must fit the reduced viewport",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await panel
    .getByRole("button", { name: "Conversations", exact: true })
    .click();
  await panel
    .getByRole("button", { name: /Thanks, that sorted it out/ })
    .click();
  await panel
    .getByText("This conversation is resolved.", { exact: true })
    .waitFor();
  assert.equal(
    await panel
      .getByRole("button", { name: "Send message", exact: true })
      .count(),
    0,
  );
  await panel
    .getByRole("button", { name: "Start a new conversation", exact: true })
    .click();
  await draft.fill("A new question about streaks.");
  await page.screenshot({
    path: `${output}/${engine}-mobile-compose.png`,
    animations: "disabled",
  });
  await panel
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  await panel
    .getByText("A new question about streaks.", { exact: true })
    .waitFor();
  const destination = await page.evaluate(
    () =>
      window.supportFixture.calls.filter((c) => c.method === "send").at(-1)
        ?.ticketId,
  );
  assert(
    destination &&
      destination !== "resolved-question" &&
      destination !== "proof-question",
  );

  const guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const guestPage = await guest.newPage();
  guestPage.setDefaultTimeout(20_000);
  guestPage.on("pageerror", (error) => errors.push(error.message));
  await guestPage.goto("http://localhost:3317/help");
  await guestPage
    .getByRole("button", { name: "Contact support", exact: true })
    .click();
  const guestPanel = guestPage.getByRole("dialog");
  await guestPanel
    .getByRole("button", {
      name: "Recover previous conversations",
      exact: true,
    })
    .click();
  await guestPanel
    .getByLabel("Email", { exact: true })
    .fill("guest@example.invalid");
  await guestPanel
    .getByRole("button", { name: "Send recovery link", exact: true })
    .click();
  await guestPanel
    .getByText("If there are conversations for that email", { exact: false })
    .waitFor();
  assert.equal(
    await guestPage.evaluate(
      () =>
        window.supportFixture.calls.filter((c) => c.method === "recover")
          .length,
    ),
    1,
  );
  await guestPanel
    .getByRole("button", { name: "Conversations", exact: true })
    .click();
  await guestPanel
    .getByRole("button", { name: "New conversation", exact: true })
    .click();
  await guestPage
    .getByLabel("Message to support", { exact: true })
    .fill("A guest question.");
  await guestPanel
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  assert.equal(
    await guestPage.evaluate(
      () =>
        window.supportFixture.calls.filter((c) => c.method === "send").length,
    ),
    0,
  );
  await guestPanel.getByLabel("Name", { exact: true }).fill("Guest");
  await guestPanel
    .getByLabel("Email", { exact: true })
    .fill("guest@example.invalid");
  await guestPanel
    .getByRole("button", { name: "Send message", exact: true })
    .click();
  await guestPanel.getByText("A guest question.", { exact: true }).waitFor();
  await guestPage.evaluate(() => window.supportFixture.setUnavailable(true));
  await guestPanel
    .getByText("Support couldn't connect", { exact: true })
    .waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  await guest.close();
  console.log(
    `Branded support passed (${engine}): ticket routing, drafts, uncertain delivery, unread state, mobile layout, resolved tickets and guest recovery. Renders: ${output}`,
  );
} catch (error) {
  if (inspectedPage) {
    console.error(await inspectedPage.locator("body").innerText());
    await inspectedPage.screenshot({ path: `${output}/${engine}-failure.png` });
  }
  throw error;
} finally {
  await browser.close();
}
