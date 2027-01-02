import { afterEach, expect, jest, test } from "bun:test";
import { createLiveUpdates } from "../src/data/live-updates";
import { affected, ReadCache } from "../src/data/read-cache";

const today = "/api/mobile/today";
const thread = "/api/replies?targetType=POST&targetId=123";
const notices = "/api/notifications";
const tick = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

afterEach(() => jest.useRealTimers());

test("only mounted consumers share active reads and hidden pages catch up on next focus", async () => {
  let reads = 0;
  const cache = new ReadCache(async () => ++reads);
  const stopOne = cache.watch([today]);
  const stopTwo = cache.watch([today]);
  await tick();
  expect(reads).toBe(1);
  stopOne();
  await cache.invalidate(["tasks"]);
  expect(cache.get(today)?.data).toBe(2);
  stopTwo();
  await cache.invalidate(["tasks"]);
  expect(reads).toBe(2);
  expect(cache.get(today)?.stale).toBe(true);
  cache.watch([today]);
  await tick();
  expect(cache.get(today)?.data).toBe(3);
  expect(affected(thread, ["comments"])).toBe(true);
  expect(affected("/api/mobile/changelog")).toBe(false);
  expect(affected("/api/moderation", ["comments"])).toBe(true);
});

test("a slow read makes progress through bursts with a single trailing request, and access revocation clears data", async () => {
  const requests: ReturnType<typeof Promise.withResolvers<string>>[] = [];
  const cache = new ReadCache(() => {
    const job = Promise.withResolvers<string>();
    requests.push(job);
    return job.promise;
  });
  cache.watch([thread]);
  await tick();
  for (let i = 0; i < 10; i++) void cache.invalidate(["comments"]);
  expect(requests.length).toBe(1);
  requests[0].resolve("first");
  await tick();
  expect(cache.get(thread)?.data).toBe("first");
  expect(requests.length).toBe(2);
  void cache.invalidate(["comments"]);
  requests[1].reject(
    Object.assign(new Error("Access changed"), { status: 403 }),
  );
  await tick();
  expect(cache.get(thread)?.data).toBeUndefined();
  expect(requests.length).toBe(3);
  requests[2].resolve("current");
  await tick();
  expect(cache.get(thread)).toEqual({
    data: "current",
    stale: false,
    loading: false,
  });
});

test("a later local edit, backgrounding or a session switch wins over late results", async () => {
  const signals: AbortSignal[] = [];
  const slow = Promise.withResolvers<string>();
  const cache = new ReadCache(async (_, signal) => {
    signals.push(signal);
    return signals.length === 1 ? "old" : slow.promise;
  });
  cache.watch([notices]);
  await tick();
  void cache.invalidate();
  await tick();
  cache.patchCache(
    () => true,
    () => "optimistic",
  );
  expect(signals[1].aborted).toBe(true);
  void cache.invalidate();
  await tick();
  cache.pause();
  expect(signals[2].aborted).toBe(true);
  expect(cache.get(notices)?.data).toBe("optimistic");
  await cache.invalidate();
  expect(signals).toHaveLength(3);
  cache.resume();
  await tick();
  cache.clear();
  slow.resolve("obsolete");
  await tick();
  expect(signals[3].aborted).toBe(true);
  expect(cache.get(notices)).toBeUndefined();
});

test("transient reads retry only while visible", async () => {
  jest.useFakeTimers();
  let reads = 0;
  const cache = new ReadCache(async () => {
    reads++;
    throw new Error("offline");
  });
  const stop = cache.watch([today]);
  await tick();
  jest.advanceTimersByTime(1000);
  await tick();
  expect(reads).toBe(2);
  stop();
  jest.advanceTimersByTime(30000);
  await tick();
  expect(reads).toBe(2);
});

test("circle-scoped events, foreground pushes, full catch-up and session changes coalesce without cross-circle data", async () => {
  jest.useFakeTimers();
  const reads: string[] = [];
  let reloads = 0;
  const reasons: string[] = [];
  const cache = new ReadCache(async (path) => reads.push(path));
  const updates = createLiveUpdates({
    cache,
    circleId: "current",
    reload: async () => {
      reloads++;
    },
    synced: (reason) => reasons.push(reason),
  });
  const media = "/api/media/clip/playback";
  const banners = "/api/banners";
  const all = [today, thread, notices, media, banners];
  cache.watch(all);
  await tick();
  const flush = async () => {
    jest.advanceTimersByTime(60);
    await tick();
    return reads.splice(0);
  };
  reads.length = 0;
  updates.push("other");
  updates.receive({ type: "refresh", circleId: "other", resources: ["tasks"] });
  expect(await flush()).toEqual([]);
  updates.receive({
    type: "refresh",
    circleId: "other",
    resources: ["circles"],
  });
  expect(await flush()).toEqual([]);
  expect(reloads).toBe(1);
  updates.receive({
    type: "refresh",
    circleId: "current",
    resources: ["comments"],
  });
  updates.mutation(["comments"]);
  updates.receive({ type: "refresh", resources: ["notifications"] });
  expect(await flush()).toEqual([thread, notices]);
  updates.receive({ type: "media" });
  updates.receive({ type: "banners" });
  expect(await flush()).toEqual([media, banners]);
  updates.push("current");
  expect(await flush()).toEqual([today, thread, notices]);
  updates.receive({ type: "session" });
  updates.catchUp("reconnected");
  expect(await flush()).toEqual(all);
  expect(reloads).toBe(2);
  expect(reasons.at(-1)).toBe("reconnected");
  updates.mutation();
  updates.cancel();
  expect(await flush()).toEqual([]);
});
