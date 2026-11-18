import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { dateKey, dayDueAt, shiftDateKey } from "@/lib/time";
import { launchFixtureBrowser } from "./browser-fixture";

const app = "http://localhost:3317";
const output = process.env.PB_SCREENSHOT_DIR;
if (output) await mkdir(output, { recursive: true });
const zone = "America/Phoenix";
const day = shiftDateKey(dateKey(zone), 35);
const browser = await launchFixtureBrowser();
try {
  for (const client of ["desktop", "mobile"] as const) {
    const mobile = client === "mobile";
    const ctx = await browser.newContext({
      viewport: mobile
        ? { width: 414, height: 896 }
        : { width: 1440, height: 960 },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    await ctx.request.get("http://localhost:3318/login", { maxRedirects: 0 });
    if (mobile) {
      await ctx.route(`${app}/**`, async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith("/api/")) return route.continue();
        const metro = `http://localhost:${process.env.EXPO_FIXTURE_PORT || "8097"}`;
        return route.fulfill({
          response: await route.fetch({
            url: metro + url.pathname + url.search,
          }),
        });
      });
    }
    const page = await ctx.newPage();
    await page.goto(app);
    const add = page.getByRole("button", { name: "Add task", exact: true });
    await add.first().waitFor();
    await page.waitForLoadState("networkidle");
    await add.first().click();
    const title = mobile
      ? "Pack for the trip"
      : "Finish the physics problem set";
    await page
      .getByLabel(mobile ? "Task" : "What will you do?", { exact: true })
      .fill(title);
    if (mobile) await page.getByLabel("Due date (optional)").fill(day);
    else {
      await page.getByLabel("Due date (optional)").click();
      const calendar = page.locator('[data-slot="calendar"]');
      const [year, month] = day.split("-").map(Number);
      await calendar
        .getByRole("combobox", { name: "Choose the Year" })
        .selectOption(String(year));
      await calendar
        .getByRole("combobox", { name: "Choose the Month" })
        .selectOption(String(month - 1));
      await calendar
        .locator(`td[data-day="${day}"]:not([data-outside]) button`)
        .click();
      await calendar.waitFor({ state: "detached" });
      assert.match(
        (await page.getByLabel("Due date (optional)").textContent()) ?? "",
        new RegExp(String(Number(day.slice(8)))),
      );
    }
    if (output)
      await page.screenshot({
        path: `${output}/${client}.png`,
        animations: "disabled",
      });
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/commitments") && r.request().method() === "POST",
    );
    await (mobile
      ? add.last()
      : page.getByRole("button", { name: "Save task", exact: true })
    ).click();
    const created = await response;
    assert.equal(created.status(), 201);
    const { task } = await created.json();
    assert.equal(task.dueAt, dayDueAt(day, zone)?.toISOString());
    await page.reload();
    await page.getByText(title, { exact: true }).first().waitFor();
    await ctx.close();
  }
} finally {
  await browser.close();
}
