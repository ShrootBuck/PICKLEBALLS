import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Page } from "playwright";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const app = "http://localhost:3317";
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const errors: string[] = [];
async function waitChecked(
  page: Page,
  question: string,
  option: string,
  checked: boolean,
) {
  await page.waitForFunction(
    ({ question, option, checked }) => {
      const poll = [...document.querySelectorAll(".dm-poll")].find(
        (element) => element.getAttribute("aria-label") === `Poll: ${question}`,
      );
      const label = [...(poll?.querySelectorAll("label") ?? [])].find(
        (element) => element.textContent === option,
      );
      return (
        label &&
        label
          .closest('[data-slot="field"]')
          ?.querySelector('[role="checkbox"]')
          ?.getAttribute("aria-checked") === String(checked)
      );
    },
    { question, option, checked },
  );
}
try {
  const you = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const eddie = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const page = await you.newPage();
  const peer = await eddie.newPage();
  for (const tab of [page, peer])
    tab.on("pageerror", (error) => errors.push(error.message));
  await you.request.get("http://localhost:3318/login");
  await eddie.request.get("http://localhost:3318/login?user=eddie");
  const inbox = await (await you.request.get(`${app}/api/messages`)).json();
  const group = inbox.conversations.find(
    (chat: { kind: string }) => chat.kind === "group",
  );
  const direct = inbox.conversations.find(
    (chat: { kind: string }) => chat.kind === "direct",
  );
  assert.ok(group && direct);
  await page.goto(`${app}/messages?chat=${direct.id}`);
  await page.locator(".dm-composer").waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Create poll", exact: true })
      .count(),
    0,
  );
  await page.waitForLoadState("networkidle");
  await page.goto(`${app}/messages?chat=${group.id}`);
  await peer.goto(`${app}/messages?chat=${group.id}`);
  await page.bringToFront();
  const draft = page.getByRole("textbox", {
    name: `Message ${group.group.name}`,
    exact: true,
  });
  await draft.fill("Keep this message draft");
  const singleQuestion = `Which practice exam? ${randomUUID().slice(0, 6)}`;
  const question = `When should we study? ${randomUUID().slice(0, 6)}`;
  await page.getByRole("button", { name: "Create poll", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create poll", exact: true });
  await dialog
    .getByRole("textbox", { name: "Question", exact: true })
    .fill(question);
  await dialog
    .getByRole("textbox", { name: "Option 1", exact: true })
    .fill("Friday after school");
  await dialog
    .getByRole("textbox", { name: "Option 2", exact: true })
    .fill("Saturday morning");
  await dialog.getByRole("button", { name: "Add option", exact: true }).click();
  await dialog
    .getByRole("textbox", { name: "Option 3", exact: true })
    .fill("Sunday afternoon");
  await dialog
    .getByRole("checkbox", { name: "Allow multiple answers", exact: true })
    .click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `/private/tmp/pb-polls-${engine}-create.png` });
  // Lose the first HTTP response after the server commits. Retrying must reuse
  // the original client ID even if realtime hasn't acknowledged the send yet.
  await page.route(
    `**/api/messages/${group.id}/polls`,
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await dialog.getByRole("button", { name: "Send poll", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () =>
      document.querySelector(".dm-poll") ||
      document.querySelector('[data-send-state="failed"]'),
  );
  const retry = page.getByRole("button", { name: "Retry send", exact: true });
  if (await retry.isVisible()) await retry.click();
  const poll = page.getByRole("region", {
    name: `Poll: ${question}`,
    exact: true,
  });
  await poll.waitFor();
  assert.equal(await draft.inputValue(), "Keep this message draft");
  const thread = await (
    await you.request.get(`${app}/api/messages/${group.id}`)
  ).json();
  assert.equal(
    thread.messages.filter(
      (message: { poll?: { question: string } }) =>
        message.poll?.question === question,
    ).length,
    1,
  );
  await poll
    .getByRole("checkbox", { name: "Friday after school", exact: true })
    .click();
  await waitChecked(page, question, "Friday after school", true);
  await poll
    .getByRole("checkbox", { name: "Saturday morning", exact: true })
    .click();
  await waitChecked(page, question, "Saturday morning", true);
  await peer.bringToFront();
  const peerPoll = peer.getByRole("region", {
    name: `Poll: ${question}`,
    exact: true,
  });
  await peerPoll.getByText("1 voter", { exact: true }).waitFor();
  assert.equal(
    await peerPoll
      .getByRole("button", { name: "Close poll", exact: true })
      .count(),
    0,
  );
  await peerPoll
    .getByRole("checkbox", { name: "Friday after school", exact: true })
    .click();
  await waitChecked(peer, question, "Friday after school", true);
  await peerPoll.getByText("2 voters", { exact: true }).waitFor();
  await peerPoll
    .getByRole("button", { name: "View votes", exact: true })
    .click();
  const votes = peer.getByRole("dialog", { name: "Votes", exact: true });
  await votes.getByText(/You/).first().waitFor();
  assert.ok((await votes.textContent())?.includes("You"));
  await votes.getByRole("button", { name: "Close", exact: true }).click();
  await page.bringToFront();
  await poll.getByText("2 voters", { exact: true }).waitFor();
  await page.waitForTimeout(800);
  await page.screenshot({
    path: `/private/tmp/pb-polls-${engine}-desktop.png`,
  });
  // Recover votes after a disconnect/reload, then remove the entire ballot.
  await page.waitForLoadState("networkidle");
  await page.reload();
  await waitChecked(page, question, "Friday after school", true);
  await waitChecked(page, question, "Saturday morning", true);
  await poll.getByRole("button", { name: "Remove vote", exact: true }).click();
  await waitChecked(page, question, "Friday after school", false);
  await waitChecked(page, question, "Saturday morning", false);
  await poll.getByText("1 voter", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `/private/tmp/pb-polls-${engine}-mobile.png` });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 320, height: 740 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Create poll", exact: true }).click();
  await dialog
    .getByRole("textbox", { name: "Question", exact: true })
    .fill(singleQuestion);
  await dialog
    .getByRole("textbox", { name: "Option 1", exact: true })
    .fill("Mechanics");
  await dialog
    .getByRole("textbox", { name: "Option 2", exact: true })
    .fill("Electricity and magnetism");
  // Single choice is the default; additional options stop at ten.
  assert.equal(
    await dialog
      .getByRole("checkbox", { name: "Allow multiple answers", exact: true })
      .isChecked(),
    false,
  );
  for (let index = 3; index <= 10; index++) {
    await dialog
      .getByRole("button", { name: "Add option", exact: true })
      .click();
    await dialog
      .getByRole("textbox", { name: `Option ${index}`, exact: true })
      .fill(`Practice set ${index}`);
  }
  assert.equal(
    await dialog
      .getByRole("button", { name: "Add option", exact: true })
      .count(),
    0,
  );
  await page.waitForTimeout(800);
  await page.screenshot({
    path: `/private/tmp/pb-polls-${engine}-mobile-create.png`,
  });
  for (let index = 10; index >= 3; index--)
    await dialog
      .getByRole("button", { name: `Remove option ${index}`, exact: true })
      .click();
  await dialog.getByRole("button", { name: "Send poll", exact: true }).click();
  const single = page.getByRole("region", {
    name: `Poll: ${singleQuestion}`,
    exact: true,
  });
  await single
    .getByRole("checkbox", { name: "Mechanics", exact: true })
    .click();
  await waitChecked(page, singleQuestion, "Mechanics", true);
  await single
    .getByRole("checkbox", { name: "Electricity and magnetism", exact: true })
    .click();
  await waitChecked(page, singleQuestion, "Electricity and magnetism", true);
  await waitChecked(page, singleQuestion, "Mechanics", false);
  await poll.getByRole("button", { name: "Close poll", exact: true }).click();
  await poll.getByText("Poll closed", { exact: true }).waitFor();
  await peer.bringToFront();
  await peerPoll.getByText("Poll closed", { exact: true }).waitFor();
  assert.equal(await peerPoll.getByRole("checkbox").first().isDisabled(), true);
  assert.equal(
    await peerPoll
      .getByRole("button", { name: "Remove vote", exact: true })
      .count(),
    0,
  );
  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    storageState: await you.storageState(),
    serviceWorkers: "block",
  });
  const phone = await phoneContext.newPage();
  phone.on("pageerror", (error) => errors.push(error.message));
  await phone.goto(`${app}/messages?chat=${group.id}`);
  const phonePoll = phone.getByRole("region", {
    name: `Poll: ${singleQuestion}`,
    exact: true,
  });
  await phonePoll.waitFor();
  const phoneMessage = phonePoll.locator(
    "xpath=ancestor::*[@data-slot='message'][1]",
  );
  await phoneMessage
    .getByRole("button", { name: "React to message", exact: true })
    .click();
  await phone.getByRole("button", { name: "React 🔥", exact: true }).click();
  await phoneMessage
    .getByRole("button", { name: "🔥 reaction, remove yours", exact: true })
    .waitFor();
  await phone.waitForTimeout(800);
  await phone.screenshot({ path: `/private/tmp/pb-polls-${engine}-touch.png` });
  await phone.setViewportSize({ width: 320, height: 740 });
  assert.ok(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await phone.getByRole("button", { name: "Create poll", exact: true }).click();
  await phone
    .getByRole("dialog", { name: "Create poll", exact: true })
    .waitFor();
  await phone.waitForTimeout(500);
  await phone.screenshot({
    path: `/private/tmp/pb-polls-${engine}-touch-create.png`,
  });
  assert.deepEqual(errors, []);
  console.log(
    `Polls passed in ${engine}: creation, retry deduplication, live voting, named voters, reload recovery, single/multiple choices, vote removal, creator closing, desktop and mobile layouts.`,
  );
} finally {
  await browser.close();
}
