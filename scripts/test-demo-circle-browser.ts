import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import {
  archiveHref,
  archiveWeeks,
  demoPosts,
  pendingProof,
} from "../lib/demo-circle";
import { launchFixtureBrowser } from "./browser-fixture";

const browser = await launchFixtureBrowser();
const origin = "http://localhost:3317";
const shots = process.argv.includes("--webkit")
  ? "/private/tmp/pickleballs-demo-circle/webkit"
  : "/private/tmp/pickleballs-demo-circle";
await mkdir(shots, { recursive: true });
try {
  // A visitor and a crawler can follow the whole month without signing in or running JS.
  const reader = await browser.newContext({
    javaScriptEnabled: false,
    baseURL: origin,
  });
  const archive = await reader.newPage();
  const seen = new Set<string>();
  for (const week of archiveWeeks) {
    const response = await archive.goto(archiveHref(week.start));
    assert.equal(response?.status(), 200);
    const links = await archive
      .locator(".demo-post-title a")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
    for (const link of links) {
      assert.ok(link);
      assert.ok(!seen.has(link));
      seen.add(link);
    }
  }
  assert.equal(new Set(demoPosts.map((post) => post.date)).size, 31);
  assert.deepEqual(
    seen,
    new Set(demoPosts.map((post) => `/demo/posts/${post.slug}`)),
  );
  await archive.goto("/demo/posts/crew-roll-call");
  assert.ok(
    await archive.getByText("One song all the way through.").isVisible(),
  );
  await reader.close();

  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({
      baseURL: origin,
      viewport: { width, height: width > 400 ? 1000 : 844 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.error(error.message);
    });
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET" && request.method() !== "HEAD")
        writes.push(request.url());
    });
    async function capture(name: string) {
      await page.evaluate(() => document.fonts.ready);
      for (const img of await page.locator(".demo-photo img").all()) {
        if ((await img.getAttribute("loading")) === "eager")
          await img.evaluate((node) => (node as HTMLImageElement).decode());
      }
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            (document.querySelector("main")?.scrollWidth ?? 0) <= innerWidth,
        ),
        `${name} overflows`,
      );
      if (width !== 320)
        await page.screenshot({ path: `${shots}/${name}-${width}.png` });
    }
    await page.goto("/");
    await capture("homepage");
    await page.getByRole("link", { name: "Explore a demo circle" }).click();
    await page.getByRole("heading", { name: "Circle feed" }).waitFor();
    await capture("feed");
    await page.getByRole("link", { name: "Review proof" }).click();
    await page.getByRole("heading", { name: "Notebook" }).waitFor();
    await capture("proof");
    await page.getByRole("button", { name: "Approve proof" }).click();
    await page.getByText("You approved the proof.", { exact: false }).waitFor();
    if (width !== 320) {
      await page
        .getByRole("button", { name: "Reset demo review" })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/review-${width}.png` });
    }
    await page.getByRole("link", { name: "Today", exact: true }).click();
    const task = page
      .locator(".demo-task")
      .filter({ hasText: "Physics problem set" });
    await task.getByText("Verified").waitFor();
    await capture("today");
    await page.reload();
    await task.getByText("Verified").waitFor();
    await page.getByRole("link", { name: "View your review" }).click();
    await page.getByRole("button", { name: "Reset demo review" }).click();
    await page.getByRole("button", { name: "Challenge proof" }).click();
    await page
      .getByText("You challenged the proof.", { exact: false })
      .waitFor();
    await page.getByRole("link", { name: "Circle feed", exact: true }).click();
    await page.getByRole("heading", { name: "Circle feed" }).waitFor();
    await page
      .locator("article")
      .first()
      .getByText("Challenged", { exact: true })
      .waitFor();

    const guest = await browser.newContext({ baseURL: origin });
    const fresh = await guest.newPage();
    await fresh.goto(`/demo/posts/${pendingProof}`);
    await fresh.getByRole("button", { name: "Approve proof" }).waitFor();
    await guest.close();

    await page.getByRole("link", { name: "Members", exact: true }).click();
    await page.getByRole("heading", { name: "Circle members" }).waitFor();
    await capture("members");
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    await context.close();
  }
  console.log(
    `Public archive, deep links, isolated review, task status and responsive renders passed. PNGs in ${shots}`,
  );
} finally {
  await browser.close();
}
