import { expect, test } from "bun:test";
import { serializePrismaTransaction } from "@/lib/prisma-pg";

function fixture() {
  const calls: string[] = [];
  let active = 0;
  let maximum = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const failure = new Error("Original driver failure");
  const query = async ({ sql }: { sql: string }) => {
    active++;
    maximum = Math.max(maximum, active);
    calls.push(sql);
    try {
      if (sql === "slow") await gate;
      if (sql === "fail") throw failure;
      return { columnNames: [], columnTypes: [], rows: [] };
    } finally {
      active--;
    }
  };
  const tx = serializePrismaTransaction({
    provider: "postgres",
    adapterName: "fixture",
    options: { usePhantomQuery: false },
    queryRaw: query,
    executeRaw: async (queryInput) => {
      await query(queryInput);
      return 1;
    },
    commit: async () => {
      expect(active).toBe(0);
      calls.push("release:commit");
    },
    rollback: async () => {
      expect(active).toBe(0);
      calls.push("release:rollback");
    },
    async createSavepoint(name) {
      await this.executeRaw({
        sql: `SAVEPOINT ${name}`,
        args: [],
        argTypes: [],
      });
    },
  });
  const read = (sql: string) => tx.queryRaw({ sql, args: [], argTypes: [] });
  return { tx, read, calls, release, failure, maximum: () => maximum };
}

test("relation reads, writes and release hooks share one transaction queue", async () => {
  const f = fixture();
  const reads = [f.read("slow"), f.read("entries"), f.read("schedules")];
  const savepoint = f.tx.createSavepoint?.("nested");
  const commitSql = f.tx.executeRaw({ sql: "COMMIT", args: [], argTypes: [] });
  const released = f.tx.commit();
  await Promise.resolve();
  expect(f.calls).toEqual(["slow"]);
  f.release();
  await Promise.all([...reads, savepoint, commitSql, released]);
  expect(f.maximum()).toBe(1);
  expect(f.calls).toEqual([
    "slow",
    "entries",
    "schedules",
    "SAVEPOINT nested",
    "COMMIT",
    "release:commit",
  ]);
});

test("errors retain their identity and do not block rollback or another transaction", async () => {
  const first = fixture();
  const second = fixture();
  const held = first.read("slow");
  await second.read("independent");
  expect(second.calls).toEqual(["independent"]);
  const failed = first.read("fail").catch((error: unknown) => error);
  const rollback = first.tx.executeRaw({
    sql: "ROLLBACK",
    args: [],
    argTypes: [],
  });
  const released = first.tx.rollback();
  first.release();
  const [, error] = await Promise.all([held, failed, rollback, released]);
  expect(error).toBe(first.failure);
  expect(first.maximum()).toBe(1);
  expect(first.calls).toEqual(["slow", "fail", "ROLLBACK", "release:rollback"]);
});
