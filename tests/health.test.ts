import { expect, mock, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const transaction = mock(async (_queries: unknown[]) => {});
const model = { findFirst: () => Promise.resolve(null) };
mock.module("../lib/prisma", () => ({
  getPrisma: () => ({
    $transaction: transaction,
    user: model,
    commitment: model,
    directMessage: model,
    mediaUpload: model,
    notification: model,
  }),
}));
const { checkHealth } = await import("../lib/readiness");
const { GET } = await import("../app/api/health/route");

test("probes share successful database checks for 30 seconds and retry failures", async () => {
  let now = 1_000;
  const clock = spyOn(performance, "now").mockImplementation(() => now);
  try {
    await Promise.all([checkHealth(), checkHealth(), checkHealth()]);
    expect(transaction).toHaveBeenCalledTimes(1);
    now += 29_999;
    await checkHealth();
    expect(transaction).toHaveBeenCalledTimes(1);
    now++;
    transaction.mockRejectedValueOnce(new Error("database unavailable"));
    expect((await GET(new Request("http://localhost/api/health"))).status).toBe(
      503,
    );
    expect(transaction).toHaveBeenCalledTimes(2);
    // Do not cache a failed check or require a restart after recovery.
    expect((await GET(new Request("http://localhost/api/health"))).status).toBe(
      200,
    );
    expect(transaction).toHaveBeenCalledTimes(3);

    const temp = mkdtempSync(join(tmpdir(), "pb-health-"));
    const previous = process.env.PB_DRAIN_FILE;
    try {
      process.env.PB_DRAIN_FILE = join(temp, "draining");
      writeFileSync(process.env.PB_DRAIN_FILE, "draining");
      // A cached success must never hide a shutdown from the proxy.
      expect(
        (await GET(new Request("http://localhost/api/health?ready=1"))).status,
      ).toBe(503);
      expect(
        (await GET(new Request("http://localhost/api/health"))).status,
      ).toBe(200);
      expect(transaction).toHaveBeenCalledTimes(3);
    } finally {
      if (previous === undefined) delete process.env.PB_DRAIN_FILE;
      else process.env.PB_DRAIN_FILE = previous;
      rmSync(temp, { recursive: true });
    }
  } finally {
    clock.mockRestore();
  }
});
