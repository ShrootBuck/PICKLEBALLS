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
    context.setDefaultTimeout(90000);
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
    for (const path of [
      "/messages",
      "/bucket-list/example",
      "/superadmin/feedback",
      "/api/messages",
      "/api/bucket-list",
      "/api/sleep",
      "/api/screen-time",
      "/api/support",
      "/api/superadmin/support",
    ]) {
      const response = await context.request.get(app + path, {
        maxRedirects: 0,
      });
      assert.equal(response.status(), 404, path);
    }
    const oldPhoto = await context.request.get(
      `${app}/api/proofs/demo-proof-0/image`,
    );
    assert.equal(oldPhoto.status(), 200);
    const oldLink = await context.request.get(
      `${app}/api/mobile/legacy-focus?id=demo-proof-0`,
    );
    assert.equal(
      (await oldLink.json()).path,
      "/posts/proof/demo-proof-0?circle=demo-circle",
    );
    const photoUrl = `${app}/api/media/proof_demo-proof-0`;
    const photo = await context.request.get(photoUrl);
    assert.equal(photo.status(), 200);
    assert.deepEqual(await oldPhoto.body(), await photo.body());
    assert.equal(photo.headers()["content-type"], "image/png");
    const otherCircle = await context.request.get(photoUrl, {
      headers: { "x-pb-circle": "demo-other" },
    });
    assert.equal(otherCircle.status(), 404);
    for (const path of [
      "/api/replies?targetType=BUCKET_ITEM&targetId=x",
      "/api/mentions?conversationId=x",
    ]) {
      assert.equal((await context.request.get(app + path)).status(), 400, path);
    }
    assert.equal(
      (await context.request.get(`${app}/api/circles`)).status(),
      405,
    );
    const privateUpload = await context.request.post(`${app}/api/media`, {
      headers: { origin: app },
      data: { mimeType: "image/png", sizeBytes: 1, directConversationId: "x" },
    });
    assert.equal(privateUpload.status(), 400);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`Rendered the ${name} web interface.`);
  }
} finally {
  await browser.close();
}
