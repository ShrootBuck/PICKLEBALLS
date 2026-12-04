import assert from "node:assert/strict";
import sharp from "sharp";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.goto("http://localhost:3318/login");
  const title = `Unload regression ${Date.now()}`;
  const created = await page.request.post(
    "http://localhost:3317/api/commitments",
    {
      headers: { origin: "http://localhost:3317" },
      data: { title, circleId: "demo-circle" },
    },
  );
  assert.equal(created.status(), 201, await created.text());
  const { task } = await created.json();
  await page.goto("http://localhost:3317/feed");
  await page
    .getByRole("button", { name: "Post proof", exact: true })
    .first()
    .click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  await sheet.getByRole("button", { name: title }).click();
  await sheet.locator("input[multiple]").setInputFiles({
    name: "proof.png",
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 16, height: 16, channels: 3, background: "green" },
    })
      .png()
      .toBuffer(),
  });
  const warns = () =>
    page.evaluate(
      () =>
        !window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    );
  assert.equal(await warns(), true, "Selected attachment is still local");
  await sheet.getByRole("button", { name: "Next" }).click();
  await sheet.getByLabel("Add a caption", { exact: false }).fill("Finished it");
  const submit = sheet.getByRole("button", { name: "Post proof", exact: true });
  const endpoint = `**/api/commitments/${task.id}/proof`;
  // Exercise both proof responses without running a video encoding worker.
  await page.route(
    endpoint,
    (route) => route.fulfill({ status: 503, json: { error: "Retry test" } }),
    { times: 1 },
  );
  await submit.click();
  await sheet.getByText("Retry test").waitFor();
  assert.equal(await warns(), true, "Failed submission keeps its draft");
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await sheet.waitFor({ state: "hidden" });
  assert.equal(await warns(), true, "Closed unsaved proof stays protected");
  await page
    .getByRole("button", { name: "Post proof", exact: true })
    .first()
    .click();
  await sheet.getByRole("button", { name: title }).click();
  assert.equal(
    await sheet.getByLabel("Add a caption", { exact: false }).inputValue(),
    "Finished it",
  );
  await page.route(
    endpoint,
    (route) =>
      route.fulfill({ status: 202, json: { pending: { id: "processing" } } }),
    { times: 1 },
  );
  const instant = page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        window.addEventListener(
          "pb:media-pending",
          () =>
            resolve(
              !window.dispatchEvent(
                new Event("beforeunload", { cancelable: true }),
              ),
            ),
          { once: true },
        );
      }),
  );
  await submit.click();
  assert.equal(
    await instant,
    false,
    "Already safe at the instant processing is handed off",
  );
  await sheet.waitFor({ state: "hidden" });
  assert.equal(await warns(), false);
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.accept();
  });
  await page.reload();
  assert.deepEqual(dialogs, []);
  console.log(
    "Proof attachment, failed save, closed draft, accepted processing and native reload passed.",
  );
} finally {
  await browser.close();
}
