import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const output = "/tmp/pb-dismiss-renders";
await mkdir(output, { recursive: true });
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 960 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    const page = await context.newPage();
    await page.goto("http://localhost:3318/login");
    await page.goto("http://localhost:3317/messages");
    await page.getByRole("link", { name: /Eddie/ }).first().waitFor();
    const href = await page
      .getByRole("link", { name: /Eddie/ })
      .first()
      .getAttribute("href");
    assert.ok(href);
    await page.goto(new URL(href, page.url()).href);
    const composer = page.getByRole("textbox", {
      name: "Message Eddie",
      exact: true,
    });
    await composer.waitFor();
    const id = new URL(page.url()).searchParams.get("chat");
    assert.ok(id);
    // Restore a reply-only draft without sending a message to another account.
    await page.evaluate((chat) => {
      sessionStorage.setItem(
        "pb:messages:v1:demo-you",
        JSON.stringify({
          drafts: { [chat]: { body: "", replyToId: "dismiss-regression" } },
          outbox: [],
        }),
      );
    }, id);
    await page.goto(`http://localhost:3317/messages?chat=${id}`);
    await page
      .getByRole("button", { name: "Cancel reply", exact: true })
      .waitFor();
    await page.locator('input[type="file"]').setInputFiles({
      name: "attachment.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Attachment preview"),
    });
    await composer.focus();
    await page.screenshot({
      path: `${output}/${mobile ? "mobile" : "desktop"}.png`,
      fullPage: true,
    });
    for (const name of ["Remove attachment.txt", "Cancel reply"]) {
      const button = page.getByRole("button", { name, exact: true });
      await button.scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      const box = await button.boundingBox();
      assert.ok(box);
      // Hold at the edge: scaling the button used to move its hit area away.
      if (mobile) {
        await page.touchscreen.tap(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
      } else {
        await page.mouse.move(box.x + 0.5, box.y + box.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(160);
        await page.mouse.up();
      }
      await button.waitFor({ state: "hidden", timeout: 3000 });
    }
    const saved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("pb:messages:v1:demo-you") ?? "{}"),
    );
    assert.equal(saved.drafts[id], undefined);
    await context.close();
  }
  console.log(
    `Passed desktop/mobile attachment and reply dismissal. Renders: ${output}`,
  );
} finally {
  await browser.close();
}
