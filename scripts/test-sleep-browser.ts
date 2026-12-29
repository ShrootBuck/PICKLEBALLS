// Run against bun run test:fixture. Only disposable members have their grants changed.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { dateKey, shiftDateKey } from "../lib/time";
import { launchFixtureBrowser } from "./browser-fixture";

const origin = "http://localhost:3317";
const output = process.env.PB_SLEEP_RENDERS || "/private/tmp/pb-sleep-ui";
await mkdir(output, { recursive: true });
const browser = await launchFixtureBrowser();
const day = dateKey("America/Phoenix", new Date(Date.now() - 12 * 3600_000));
const makeSamples = (person: number) => {
  const samples = [];
  for (let i = 0; i < 32; i++) {
    if (i === 9 || i === 21) continue;
    const start =
      Date.parse(`${shiftDateKey(day, -i)}T06:00:00Z`) +
      (person * 35 + ((i * 63) % 95)) * 60_000;
    let at = start;
    const span = [
      20, 41, 52, 6, 19, 48, 31, 25, 37, 7, 19, 52, 21, 15, 6, 41, 24,
    ];
    const stages = [
      "core",
      "deep",
      "core",
      "awake",
      "rem",
      "core",
      "deep",
      "core",
      "rem",
      "awake",
      "core",
      "deep",
      "core",
      "rem",
      "awake",
      "core",
      "rem",
    ];
    for (const [j, m] of span.entries()) {
      const end =
        at +
        (m + (j % 4 === 0 ? ((i * 7 + person * 12) % 21) - 5 : 0)) * 60_000;
      samples.push({
        id: crypto.randomUUID(),
        start: at,
        end,
        stage: stages[j],
        timeZone: "America/Phoenix",
      });
      at = end;
    }
  }
  return samples;
};
try {
  const context = await browser.newContext({
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const headers = { origin };
  const users = ["you", "eddie", "sam", "jules"];
  for (const [i, user] of users.entries()) {
    const who = await browser.newContext({ serviceWorkers: "block" });
    await who.request.get(`http://localhost:3318/login?user=${user}`, {
      maxRedirects: 0,
    });
    const req = who.request;
    const data = {
      viewerId: `demo-${user}`,
      circleId: "demo-circle",
      audience: "circle",
      action: "enable",
      consent: "sleep-v1",
    };
    const res = await req.post(`${origin}/api/sleep/board`, { headers, data });
    assert.equal(res.status(), 200, await res.text());
    const { grant } = await res.json();
    const upload = await req.post(`${origin}/api/sleep/sync`, {
      headers: { Authorization: `Bearer ${grant.token}` },
      data: { batch: 1, done: true, deleted: [], samples: makeSamples(i) },
    });
    assert.equal(upload.status(), 200, await upload.text());
    const site = await req.post(`${origin}/api/sleep/board`, {
      headers,
      data: {
        ...data,
        circleId: undefined,
        audience: "website",
        connectionId: grant.connectionId,
      },
    });
    if (i !== 0) assert.equal(site.status(), 403);
    else assert([200, 403].includes(site.status()));
    await who.close();
  }
  await context.request.get("http://localhost:3318/login", { maxRedirects: 0 });
  assert.equal(
    (await context.request.get(`${origin}/api/sleep/published`)).status(),
    404,
  );
  const other = await context.request.get(
    `${origin}/api/sleep/board?circle=demo-other`,
  );
  assert.deepEqual((await other.json()).members, []);
  for (const [name, width, height] of [
    ["desktop", 1440, 1030],
    ["mobile", 390, 844],
    ["small", 320, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`${origin}/sleep?day=${day}`);
    await page
      .getByRole("slider", { name: "Explore sleep stages" })
      .first()
      .waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    assert(
      await page.evaluate(() => {
        const main = document.querySelector("#main");
        return (
          main &&
          document.documentElement.scrollWidth <= innerWidth &&
          main.scrollWidth <= main.clientWidth + 1
        );
      }),
    );
    await page.screenshot({
      path: `${output}/pickle-${name}.png`,
      fullPage: true,
    });
    if (width < 768) {
      await page
        .getByRole("slider")
        .first()
        .evaluate((el) =>
          el.scrollIntoView({ block: "center", behavior: "instant" }),
        );
      await page.waitForTimeout(200);
      await page.screenshot({
        path: `${output}/pickle-${name}-stages.png`,
      });
    }
    await page.getByRole("link", { name: /Eddie/ }).first().click();
    await page.waitForURL(/member=demo-eddie/);
    await page.getByRole("slider").first().press("ArrowRight");
    await page.getByRole("button", { name: "Previous day" }).click();
    await page.waitForURL(new RegExp(shiftDateKey(day, -1)));
  }
  assert.deepEqual(errors, []);
  console.log(
    "Sleep sync, circle scoping, publishing permissions, three layouts and day/member navigation passed.",
  );
} finally {
  await browser.close();
}
