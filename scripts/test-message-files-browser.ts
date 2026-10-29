import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import sharp from "sharp";
import { fixtureEnvironment, launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const browser = await launchFixtureBrowser();
const directory = await mkdtemp(join(tmpdir(), "pb-message-files-"));
const pg = new Client({ connectionString: fixtureEnvironment.DATABASE_URL });
await pg.connect();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const peerContext = await browser.newContext({ serviceWorkers: "block" });
  const stranger = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  const peer = await peerContext.newPage();
  const outsider = await stranger.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("http://localhost:3318/login");
  await peer.goto("http://localhost:3318/login?user=eddie");
  await outsider.goto("http://localhost:3318/login?user=sam");
  await page.waitForTimeout(1200);
  const inbox = await (await context.request.get(`${app}/api/messages`)).json();
  const chat = inbox.conversations.find(
    (chat: { person?: { id: string } }) => chat.person?.id === "demo-eddie",
  ).id;
  const group = inbox.conversations.find(
    (chat: { kind: string }) => chat.kind === "group",
  ).id;
  // Every run owns disposable demo conversations, including failed prior runs.
  await pg.query(
    'DELETE FROM "DirectMessage" WHERE "conversationId" = ANY($1::text[])',
    [[chat, group]],
  );
  await pg.query(
    'DELETE FROM "MediaUpload" WHERE "directConversationId" = ANY($1::text[])',
    [[chat, group]],
  );
  await pg.query('DELETE FROM "RateLimit" WHERE key LIKE $1', [
    "app:%:demo-you",
  ]);
  const modern = { "x-pb-message-files": "1" };
  const headers = { origin: app, ...modern };
  const thread = async (id = chat) =>
    (
      await context.request.get(`${app}/api/messages/${id}`, {
        headers: modern,
      })
    ).json();
  await page.goto(`${app}/messages?chat=${chat}`);
  await page
    .getByRole("textbox", { name: "Message Eddie", exact: true })
    .waitFor();
  const bytes = Buffer.alloc(17 * 1024 * 1024 + 23, 0x61);
  const archive = join(directory, "robotics-design.zip");
  await writeFile(archive, bytes);
  const partAttempts = new Map<number, number>();
  let interrupt = true;
  await page.route("http://127.0.0.1:3318/**", async (route) => {
    const url = new URL(route.request().url());
    if (
      route.request().method() === "PUT" &&
      url.searchParams.has("partNumber")
    ) {
      const part = Number(url.searchParams.get("partNumber"));
      partAttempts.set(part, (partAttempts.get(part) ?? 0) + 1);
      if (part === 2 && interrupt) {
        await route.abort("connectionfailed");
        return;
      }
    }
    await route.continue();
  });
  await page.getByRole("button", { name: "Attach files", exact: true }).click();
  await page.getByLabel("Choose message attachments").setInputFiles(archive);
  await page.getByText("1 / 10 files", { exact: false }).waitFor();
  await page
    .getByRole("textbox", { name: "Message Eddie", exact: true })
    .fill(
      "Here are the design files. The archive includes the CAD model and notes.",
    );
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  for (let i = 0; !partAttempts.has(2); i++) {
    if (i >= 200)
      throw new Error(
        `Upload failed before second chunk: ${await page.locator(".dm-thread").innerText()}`,
      );
    await page.waitForTimeout(100);
  }
  assert.equal(partAttempts.get(1), 1);
  await page.reload();
  await page
    .getByRole("button", { name: "Reselect files to resume" })
    .waitFor();
  interrupt = false;
  await page.getByLabel("Reselect original attachments").setInputFiles(archive);
  await page
    .getByLabel("Download robotics-design.zip", { exact: true })
    .waitFor({ timeout: 60000 })
    .catch(async (error) => {
      console.log(await page.locator(".dm-thread").innerText());
      throw error;
    });
  assert.equal(
    partAttempts.get(1),
    1,
    "reload resumes without uploading the completed first chunk",
  );
  let messages = (await thread()).messages;
  const message = messages.find((message: { mediaIds: string[] }) =>
    message.mediaIds.some((id) => id.startsWith("f_")),
  );
  assert.ok(message);
  const id = message.mediaIds[0];
  assert.equal(
    (
      await pg.query(
        'SELECT count(*)::int AS n FROM "MediaUpload" WHERE "directConversationId"=$1 AND "fileName"=$2',
        [chat, "robotics-design.zip"],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (await stranger.request.get(`${app}/api/media/${id}`)).status(),
    404,
  );
  const range = await peerContext.request.get(`${app}/api/media/${id}`, {
    headers: { range: "bytes=8388608-8388623" },
  });
  assert.equal(range.status(), 206);
  assert.deepEqual(await range.body(), bytes.subarray(8388608, 8388624));
  assert.match(range.headers()["content-disposition"], /^attachment;/);
  assert.match(range.headers()["content-disposition"], /robotics-design.zip/);
  assert.equal(range.headers()["content-type"], "application/octet-stream");
  assert.match(range.headers()["cache-control"], /no-store/);
  assert.equal(range.headers()["x-content-type-options"], "nosniff");
  const full = await peerContext.request.get(`${app}/api/media/${id}`);
  assert.deepEqual(await full.body(), bytes);
  const legacy = await (
    await context.request.get(`${app}/api/messages/${chat}`)
  ).json();
  assert.ok(
    legacy.messages
      .find((row: { id: string }) => row.id === message.id)
      .body.includes("Refresh to download"),
  );
  assert.equal(
    legacy.messages.find((row: { id: string }) => row.id === message.id)
      .mediaIds.length,
    0,
  );
  // Idempotent initiation must not spend the upload budget twice.
  const ticket = {
    uploadKey: randomUUID(),
    directConversationId: chat,
    fileName: "capacity.bin",
    mimeType: "application/octet-stream",
    sizeBytes: 1024 ** 3,
  };
  const before = (
    await pg.query('SELECT count FROM "RateLimit" WHERE key=$1', [
      "app:message-upload-count:demo-you",
    ])
  ).rows[0].count;
  const tickets = await Promise.all(
    [1, 2].map(() =>
      context.request.post(`${app}/api/media`, { headers, data: ticket }),
    ),
  );
  assert.ok(
    tickets.every((response) => response.ok()),
    await Promise.all(tickets.map((response) => response.text())).then(String),
  );
  const ticketIds = await Promise.all(
    tickets.map(async (response) => (await response.json()).id),
  );
  assert.equal(ticketIds[0], ticketIds[1]);
  assert.equal(
    (
      await pg.query('SELECT count FROM "RateLimit" WHERE key=$1', [
        "app:message-upload-count:demo-you",
      ])
    ).rows[0].count,
    before + 1,
  );
  assert.equal(
    (
      await context.request.post(`${app}/api/media`, {
        headers,
        data: { ...ticket, uploadKey: randomUUID(), sizeBytes: 1024 ** 3 + 1 },
      })
    ).status(),
    400,
  );
  assert.equal(
    (
      await stranger.request.post(`${app}/api/media`, {
        headers,
        data: { ...ticket, uploadKey: randomUUID() },
      })
    ).status(),
    404,
  );
  assert.equal(
    (
      await context.request.post(`${app}/api/media`, {
        headers,
        data: {
          ...ticket,
          uploadKey: randomUUID(),
          directConversationId: undefined,
        },
      })
    ).status(),
    400,
  );
  assert.equal(
    (
      await context.request.post(`${app}/api/messages/${chat}`, {
        headers,
        data: {
          clientId: randomUUID(),
          mediaIds: Array.from({ length: 11 }, () => `f_${randomUUID()}`),
        },
      })
    ).status(),
    400,
  );
  // Mixed photo and arbitrary file batch in group chat, including active content.
  const names = [
    "project-plan.pdf",
    "measurements.csv",
    "simulation.py",
    "schematic.svg",
    "readme.html",
    "results.json",
    "logs.txt",
    "parts.zip",
    "schedule.ics",
  ];
  const paths = await Promise.all(
    names.map(async (name) => {
      const path = join(directory, name);
      await writeFile(
        path,
        name.includes("html")
          ? '<script>alert("must not execute")</script>'
          : `File contents: ${name}`,
      );
      return path;
    }),
  );
  const photo = join(directory, "prototype.png");
  await sharp({
    create: { width: 32, height: 32, channels: 3, background: "#607080" },
  })
    .png()
    .toFile(photo);
  paths.push(photo);
  await page.goto(`${app}/messages?chat=${group}`);
  await page.getByRole("button", { name: "Attach files", exact: true }).click();
  await page.getByLabel("Choose message attachments").setInputFiles(paths);
  await page.getByText("10 / 10 files", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await page
    .getByLabel("Download project-plan.pdf", { exact: true })
    .waitFor({ timeout: 60000 })
    .catch(async (error) => {
      console.log(await page.locator(".dm-thread").innerText());
      throw error;
    });
  messages = (await thread(group)).messages;
  const batch = messages.find(
    (row: { mediaIds: string[] }) => row.mediaIds.length === 10,
  );
  assert.ok(batch);
  assert.equal(
    batch.mediaIds.filter((id: string) => id.startsWith("f_")).length,
    9,
  );
  assert.equal(
    batch.mediaIds.filter((id: string) => id.startsWith("i_")).length,
    1,
  );
  // Quotas reject new tickets but still allow resuming an existing ticket.
  await pg.query('UPDATE "RateLimit" SET count=100 WHERE key=$1', [
    "app:message-upload-count:demo-you",
  ]);
  assert.equal(
    (
      await context.request.post(`${app}/api/media`, {
        headers,
        data: { ...ticket, uploadKey: randomUUID() },
      })
    ).status(),
    429,
  );
  assert.equal(
    (
      await context.request.post(`${app}/api/media`, { headers, data: ticket })
    ).status(),
    200,
  );
  await pg.query('UPDATE "RateLimit" SET count=0 WHERE key=$1', [
    "app:message-upload-count:demo-you",
  ]);
  await pg.query('UPDATE "RateLimit" SET count=51200 WHERE key=$1', [
    "app:message-upload-mb:demo-you",
  ]);
  assert.equal(
    (
      await context.request.post(`${app}/api/media`, {
        headers,
        data: { ...ticket, uploadKey: randomUUID() },
      })
    ).status(),
    429,
  );
  await pg.query('DELETE FROM "RateLimit" WHERE key IN ($1,$2)', [
    "app:message-upload-count:demo-you",
    "app:message-upload-mb:demo-you",
  ]);
  // Capture clean desktop/mobile views with sent and selected files.
  await page.goto(`${app}/messages?chat=${chat}`);
  await page
    .getByLabel("Download robotics-design.zip", { exact: true })
    .waitFor();
  await page
    .getByLabel("Choose message attachments")
    .setInputFiles(paths.slice(0, 2));
  await page
    .getByRole("textbox", { name: "Message Eddie", exact: true })
    .fill("The plan and measurements are attached too.");
  const output = join(process.cwd(), "artifacts/message-files");
  await mkdir(output, { recursive: true });
  await page.screenshot({ path: join(output, "desktop.png"), fullPage: true });
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
    storageState: await context.storageState(),
  });
  const mobile = await mobileContext.newPage();
  mobile.on("pageerror", (error) => errors.push(error.message));
  await mobile.goto(`${app}/messages?chat=${chat}`);
  await mobile
    .getByRole("button", { name: "Attach files", exact: true })
    .click();
  await mobile
    .getByLabel("Choose message attachments")
    .setInputFiles(paths.slice(0, 2));
  await mobile
    .getByRole("textbox", { name: "Message Eddie", exact: true })
    .fill("The plan and measurements are attached too.");
  await mobile
    .getByLabel("Download robotics-design.zip", { exact: true })
    .waitFor();
  await mobile
    .getByRole("textbox", { name: "Message Eddie", exact: true })
    .blur();
  await mobile.screenshot({ path: join(output, "mobile.png"), fullPage: true });
  assert.ok(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "no horizontal overflow",
  );
  // Deleting a message immediately revokes downloads.
  assert.equal(
    (
      await context.request.delete(
        `${app}/api/messages/${chat}/${message.id}`,
        { headers },
      )
    ).status(),
    200,
  );
  assert.equal(
    (await peerContext.request.get(`${app}/api/media/${id}`)).status(),
    404,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Message files passed: interrupted reload/resume, exact downloads/ranges, ten mixed attachments, private access, limits, idempotence, rolling-client fallback, deletion, and responsive renders.",
  );
} finally {
  await pg.end();
  await browser.close();
  await rm(directory, { recursive: true, force: true });
}
