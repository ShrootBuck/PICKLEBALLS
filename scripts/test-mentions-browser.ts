import assert from "node:assert/strict";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const app = "http://localhost:3317";
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    hasTouch: true,
    serviceWorkers: "block",
  });
  const peer = await browser.newContext({ serviceWorkers: "block" });
  await context.request.get("http://localhost:3318/login");
  await peer.request.get("http://localhost:3318/login?user=eddie");
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Comments share the picker, preserve Markdown, and retain IDs through edits/reloads.
  const checkIn = await peer.request.post(`${app}/api/mood`, {
    headers: { origin: app },
    data: {
      valence: 60,
      journal: "Finished the physics problem set. Ready for the weekend.",
    },
  });
  assert.equal(checkIn.status(), 200);
  const { update } = await checkIn.json();
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(`${app}/posts/check-in/${update.id}`);
  await page.getByRole("button", { name: "Comment only", exact: true }).click();
  const comment = page.getByRole("textbox");
  await comment.fill("**Nice work**, @Ed");
  await page.getByRole("option", { name: "Eddie", exact: true }).click();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/replies") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const { reply } = await (await saved).json();
  const row = page.locator(`#reply-${reply.id}`);
  await row.locator(".mention-link").waitFor();
  assert.equal(await row.locator("strong").innerText(), "Nice work");
  await row.getByRole("button", { name: /^Options for / }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const edit = row.getByRole("textbox", { name: "Edit reply" });
  assert.equal(await edit.inputValue(), "**Nice work**, @Eddie");
  await edit.fill(`${await edit.inputValue()}. What about you, @Sa`);
  await page.getByRole("option", { name: "Sam", exact: true }).waitFor();
  await edit.press("Tab");
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await edit.waitFor({ state: "hidden" });
  await page.reload();
  await row.locator(".mention-link").first().waitFor();
  assert.equal(await row.locator(".mention-link").count(), 2);
  await comment.fill("Who wants to join us? @Sa");
  await page.getByRole("option", { name: "Sam", exact: true }).waitFor();
  await comment.press("Escape");
  await comment.fill("");
  await page.screenshot({
    animations: "disabled",
    path: "/private/tmp/pickleballs-mentions-comments-desktop.png",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await comment.evaluate((element) =>
    element.scrollIntoView({ block: "center" }),
  );
  await page.screenshot({
    animations: "disabled",
    path: "/private/tmp/pickleballs-mentions-comments-mobile.png",
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  const notifications = await (
    await peer.request.get(`${app}/api/notifications`, {
      headers: { origin: app },
    })
  ).json();
  const alerts = notifications.notifications.filter(
    (item: { data?: { replyId?: string } }) => item.data?.replyId === reply.id,
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, "MENTIONED");
  await comment.press("Escape");
  await comment.fill("");
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Check-in and comments" });
  const review = dialog.getByRole("textbox");
  await review.fill("Looks good, @Ed");
  await page.getByRole("option", { name: "Eddie", exact: true }).tap();
  assert.equal(await review.inputValue(), "Looks good, @Eddie ");
  await dialog.getByRole("button", { name: "Approve & comment" }).click();
  await dialog
    .locator('div[id^="reply-"]:not([id^="reply-thread-"])')
    .filter({ hasText: "Looks good, @Eddie" })
    .waitFor();
  await page.keyboard.press("Escape");

  assert.deepEqual(errors, []);
  console.log(
    "Passed: touch selection, Markdown comment mentions, edit/reload persistence, deduplicated alerts, and desktop/mobile screenshots.",
  );
} finally {
  await browser.close();
}
