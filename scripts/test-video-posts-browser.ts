// Start with PB_BROWSER_VIDEO_POSTS=1 bun run test:fixture --video.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";
import { fixturePaths } from "./fixture-paths";

Object.assign(process.env, fixtureEnvironment);
assert.equal(
  process.env.BACKGROUND_BACKEND,
  "postgres",
  "Start the video-post fixture with PB_BROWSER_VIDEO_POSTS=1.",
);
const output = await mkdtemp(join(tmpdir(), "pb-video-post-browser-"));
const { createQueueClient } = await import("../lib/queue");
const queue = await createQueueClient(true);
const db = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await db.connect();
const browser = await launchFixtureBrowser();
const expected: { id: string; note: string }[] = [];
let worker: ReturnType<typeof Bun.spawn> | undefined;
try {
  for (const dimensions of [
    { label: "desktop", width: 1440, height: 900 },
    { label: "mobile", width: 390, height: 844 },
  ]) {
    const { label, width, height } = dimensions;
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: "reduce",
      serviceWorkers: "block",
      hasTouch: label === "mobile",
    });
    const member = label === "mobile" ? "eddie" : "you";
    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    const note = `Video handoff ${label} ${Date.now()}`;
    try {
      await Promise.all([
        page.waitForResponse((response) =>
          response.url().endsWith("/api/banners"),
        ),
        page.goto(`http://localhost:3318/login?user=${member}`),
      ]);
      await page
        .getByRole("button", {
          name: "Create a task, proof, check-in, streak, or screen-time post",
        })
        .click();
      await page.getByRole("button", { name: /^Check in/ }).click();
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await page.getByRole("button", { name: "Skip for now" }).click();
      await page.getByRole("button", { name: "Skip for now" }).click();
      await page
        .getByPlaceholder("Write as much or as little as you like.")
        .fill(note);
      await page.getByRole("button", { name: "Add photos or videos" }).click();
      await page
        .locator("input[type=file]")
        .first()
        .setInputFiles(
          label === "mobile"
            ? [fixturePaths.sourceVideo, fixturePaths.proofImage]
            : [fixturePaths.sourceVideo],
        );

      const [response] = await Promise.all([
        page.waitForResponse(
          (result) =>
            result.url().endsWith("/api/media/publish") &&
            result.request().method() === "POST",
        ),
        page.getByRole("button", { name: "Share check-in" }).click(),
      ]);
      const result = await response.json();
      assert.equal(response.status(), 202, JSON.stringify(result));
      const replay = await page.request.post(response.url(), {
        headers: { origin: "http://localhost:3317" },
        data: response.request().postDataJSON(),
      });
      assert.equal(replay.status(), 202);
      assert.deepEqual(await replay.json(), result);
      expected.push({ id: result.pending.id, note });
      await page.getByText("Upload complete", { exact: true }).waitFor();
      await page
        .getByRole("dialog", { name: "What’s on your mind?" })
        .waitFor({ state: "hidden" });
      const strip = page.getByRole("complementary", {
        name: "Your processing posts",
      });
      await strip.getByText("Posting your check-in").last().waitFor();
      assert(
        await strip
          .getByText(/You can close this page/)
          .last()
          .isVisible(),
      );
      await page.screenshot({
        path: join(output, `${label}.png`),
        animations: "disabled",
      });
      const stored = await db.query(
        'SELECT "publishedAt", "mediaIds" FROM "PendingMediaPost" WHERE id = $1',
        [result.pending.id],
      );
      assert.equal(stored.rows[0].publishedAt, null);
      const media = await db.query(
        'SELECT "ready", "uploadedAt", "pendingProofId" FROM "MediaUpload" WHERE id = ANY($1::text[])',
        [stored.rows[0].mediaIds],
      );
      assert.equal(media.rowCount, label === "mobile" ? 2 : 1);
      for (const file of media.rows) {
        assert.equal(file.ready, false);
        assert(file.uploadedAt);
        assert.equal(file.pendingProofId, result.pending.id);
      }
      console.log(
        `${label}: browser confirmed upload with FFmpeg stopped. Closed tab before publication.`,
      );
    } catch (error) {
      await page.screenshot({
        path: join(output, `${label}-failure.png`),
        animations: "disabled",
      });
      throw error;
    } finally {
      await context.close();
    }
  }
  await browser.close();
  worker = Bun.spawn(
    ["bun", "--conditions=react-server", "scripts/worker.ts"],
    {
      env: {
        ...process.env,
        ...fixtureEnvironment,
        WORKER_SCHEDULES_ENABLED: "false",
      },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  const deadline = Date.now() + 60_000;
  for (const { id, note } of expected) {
    while (true) {
      const result = await db.query(
        'SELECT "publishedAt", error, "mediaIds" FROM "PendingMediaPost" WHERE id = $1',
        [id],
      );
      const post = result.rows[0];
      assert.equal(post.error, null);
      if (post.publishedAt) {
        const media = await db.query(
          'SELECT ready, claimed, "originalKey" FROM "MediaUpload" WHERE id = ANY($1::text[])',
          [post.mediaIds],
        );
        assert.equal(media.rowCount, post.mediaIds.length);
        for (const file of media.rows) {
          assert.equal(file.ready, true);
          assert.equal(file.claimed, true);
          assert.match(file.originalKey, /^originals\//);
        }
        const feedPost = await db.query(
          'SELECT count(*)::int AS count FROM "Post" WHERE kind = \'CHECK_IN\' AND body = $1 AND "mediaIds" = $2::text[]',
          [note, post.mediaIds],
        );
        assert.equal(feedPost.rows[0].count, 1);
        console.log(
          `worker: ${id} published exactly once with every browser closed`,
        );
        break;
      }
      if (Date.now() > deadline)
        throw new Error("Worker did not publish before the test deadline.");
      await Bun.sleep(500);
    }
  }
  console.log(`Renders: ${output}`);
} finally {
  worker?.kill("SIGTERM");
  await browser.close();
  await db.end();
  await queue.stop();
  await worker?.exited;
}
