// Run against the disposable fixture from bun run test:fixture.
import assert from "node:assert/strict";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const base = "http://localhost:3317";
const target = { targetType: "CHECK_IN_UPDATE", targetId: "demo-check-1-0" };
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const anonymous = await browser.newContext();
  assert.equal(
    (
      await anonymous.request.get(
        `${base}/api/likes?${new URLSearchParams(target)}`,
      )
    ).status(),
    401,
  );
  await anonymous.close();
  // Add a few actual likes through authenticated requests.
  for (const user of ["eddie", "sam", "jules", "you"]) {
    await page.request.get(`http://localhost:3318/login?user=${user}`);
    const response = await page.request.put(`${base}/api/likes`, {
      headers: { origin: base },
      data: { ...target, liked: true },
    });
    assert.equal(response.status(), 200);
  }
  assert.equal(
    (
      await page.request.get(`${base}/api/likes?targetType=INVALID&targetId=x`)
    ).status(),
    400,
  );
  assert.equal(
    (
      await page.request.get(
        `${base}/api/likes?targetType=PROOF&targetId=missing`,
      )
    ).status(),
    404,
  );
  await page.goto(`${base}/posts/check-in/${target.targetId}`);
  const trigger = page.getByRole("button", {
    name: "See who liked this post",
    exact: true,
  });
  await trigger.waitFor();
  assert.equal(await trigger.innerText(), "4 likes");
  const heart = page.getByRole("button", { name: "Unlike post", exact: true });
  assert.equal(await heart.getAttribute("aria-pressed"), "true");
  await page.screenshot({
    animations: "disabled",
    path: "/private/tmp/liked-by-post-desktop.png",
    fullPage: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Liked by", exact: true });
  await dialog.getByText("Zayd Krunz", { exact: true }).waitFor();
  assert.equal(await dialog.getByRole("listitem").count(), 4);
  await dialog.getByText("Eddie", { exact: true }).waitFor();
  await page.screenshot({
    animations: "disabled",
    path: "/private/tmp/liked-by-desktop.png",
  });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await heart.getAttribute("aria-pressed"), "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await trigger.scrollIntoViewIfNeeded();
  await page.screenshot({
    animations: "disabled",
    path: "/private/tmp/liked-by-post-mobile.png",
  });
  await trigger.click();
  await dialog.getByText("Sam", { exact: true }).waitFor();
  await page.screenshot({
    animations: "disabled",
    path: "/private/tmp/liked-by-mobile.png",
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  // A failed read can be retried without changing the like.
  await page.route("**/api/likes?*", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: '{"error":"Unavailable"}',
    }),
  );
  await trigger.click();
  await dialog.getByText("Could not load likes.", { exact: false }).waitFor();
  await page.unroute("**/api/likes?*");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await dialog.getByText("Eddie", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  // Nested dialog in comments, including a proof verdict.
  for (const [kind, id, label] of [
    ["check-in", target.targetId, "comment"],
    ["proof", "demo-proof-1", "review"],
  ]) {
    await page.goto(`${base}/posts/${kind}/${id}`);
    await page.getByRole("button", { name: /^Open \d+ comments$/ }).click();
    const discussion = page.getByRole("dialog", { name: /and comments$/ });
    await discussion.waitFor();
    const like = discussion
      .getByRole("button", { name: /Like comment by/ })
      .first();
    await like.click();
    const people = discussion
      .getByRole("button", { name: new RegExp(`See who liked .*${label}`) })
      .first();
    await people.click();
    await dialog.getByText("Zayd Krunz", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await discussion
      .getByRole("button", { name: /Unlike comment by/ })
      .first()
      .click();
    await discussion
      .getByRole("button", { name: /Like comment by/ })
      .first()
      .waitFor();
    await discussion
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await discussion.waitFor({ state: "hidden" });
  }
  // Reopen fetches current data; an unlike removes the viewer.
  await page.goto(`${base}/posts/check-in/${target.targetId}`);
  await heart.click();
  await page.getByRole("button", { name: "Like post", exact: true }).waitFor();
  await trigger.click();
  await dialog.getByText("Eddie", { exact: true }).waitFor();
  assert.equal(
    await dialog.getByText("Zayd Krunz", { exact: true }).count(),
    0,
  );
  assert.equal(await dialog.getByRole("listitem").count(), 3);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  // Leave the seed's original state for other browser suites.
  await page.request.put(`${base}/api/likes`, {
    headers: { origin: base },
    data: { ...target, liked: true },
  });
  for (const user of ["eddie", "sam", "jules"]) {
    await page.request.get(`http://localhost:3318/login?user=${user}`);
    await page.request.put(`${base}/api/likes`, {
      headers: { origin: base },
      data: { ...target, liked: false },
    });
  }
  assert.deepEqual(errors, []);
  console.log(
    "Passed: liked-by lists, read validation, separate heart/count actions, comments and reviews, retry, refresh on reopen, desktop/mobile layout.",
  );
} finally {
  await browser.close();
}
