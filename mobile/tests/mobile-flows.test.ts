import { expect, test } from "bun:test";
import type { FeedPage, SocialTask, TaskStatus } from "../../lib/social-types";
import {
  formatDuration,
  lengthChoices,
  outputSeconds,
  shouldDim,
  viewfinder,
} from "../src/data/capture";
import { feedPosts } from "../src/data/feed";
import { todayPlan } from "../src/data/today";

function task(status: TaskStatus, hour: number): SocialTask {
  const day = "2026-12-23";
  return {
    id: status,
    title: status,
    status,
    day,
    dueAt: `${day}T${hour}:00:00-07:00`,
    proof: null,
  };
}

test("Today puts the soonest actionable task first and leaves the shared cache alone", () => {
  const tasks = [
    task("VERIFIED", 10),
    task("OPEN", 19),
    task("AWAITING_REVIEW", 12),
    task("RENEGOTIATED", 15),
    task("MISSED", 11),
    task("CANCELLED", 20),
  ];
  const before = [...tasks];
  const plan = todayPlan(tasks);
  expect(plan.ordered.map((t) => t.status)).toEqual([
    "RENEGOTIATED",
    "OPEN",
    "AWAITING_REVIEW",
    "VERIFIED",
    "MISSED",
    "CANCELLED",
  ]);
  expect(plan).toMatchObject({ open: 2, pending: 1, verified: 1, total: 5 });
  expect(tasks).toEqual(before);
  expect(todayPlan([]).total).toBe(0);
});

// Feed data arrives over the wire and can span two versions of the API.
function page(...items: unknown[]): FeedPage {
  return { items, nextCursor: null } as FeedPage;
}
test("Profile keeps the first copy of a paged post and retains distinct post kinds", () => {
  const post = {
    kind: "proof",
    id: "1",
    author: { id: "author" },
    mediaIds: ["photo"],
  };
  const checkIn = { ...post, kind: "check-in", mediaIds: [] };
  expect(
    feedPosts([
      page(post),
      undefined,
      page({ ...post, mediaIds: [] }, checkIn),
    ]),
  ).toEqual([post, checkIn]);
});
test("A damaged post does not hide the rest of a profile or break older screen time photos", () => {
  const legacy = {
    id: "2",
    author: { id: "author" },
    kind: "screen-time",
    mediaId: "screen",
  };
  const noPhotos = { id: "3", author: { id: "author" }, kind: "check-in" };
  const items = feedPosts([
    page(null, { id: "1", author: null }, legacy, noPhotos),
  ]);
  expect(items.map((item) => item.mediaIds)).toEqual([["screen"], []]);
  expect(legacy).not.toHaveProperty("mediaIds");
});
test("Fit and speed match the native export duration, including the one and 600 second bounds", () => {
  const fit = { lengthMode: "fit", targetSeconds: 15, speed: 120 } as const;
  expect(outputSeconds(fit, 5.6)).toBe(5.6);
  expect(outputSeconds(fit, 1800)).toBe(15);
  const speed = { ...fit, lengthMode: "speed" } as const;
  expect(outputSeconds(speed, 3600)).toBe(30);
  expect(outputSeconds(speed, 1)).toBe(1);
  expect(outputSeconds(speed, 100000)).toBe(600);
});
test("Short clips show only achievable durations and retain the current selection", () => {
  expect(formatDuration(3.99)).toBe("4s");
  expect(formatDuration(5.58)).toBe("5.6s");
  expect(formatDuration(59.99)).toBe("1m 00s");
  for (const duration of [0.6, 1, 3, 5.6, 9.999, 10, 15, 22, 60, 61, 1200]) {
    for (const preferred of [1, 3, 5, 10, 15, 30, 60]) {
      const { value, options } = lengthChoices(duration, preferred);
      const seconds = (targetSeconds: number) =>
        outputSeconds({ lengthMode: "fit", targetSeconds, speed: 1 }, duration);
      expect(options.some((o) => o.value === value)).toBe(true);
      expect(seconds(Number(value))).toBe(seconds(preferred));
      const outputs = options.map((o) => seconds(Number(o.value)));
      expect(new Set(outputs).size).toBe(outputs.length);
    }
  }
});
test("Pauses, interruptions and failures always wake the recorder", () => {
  const live = { state: "recording", interrupted: false };
  expect(shouldDim(live)).toBe(true);
  expect(shouldDim(null)).toBe(false);
  expect(shouldDim({ ...live, state: "paused" })).toBe(false);
  expect(shouldDim({ ...live, interrupted: true })).toBe(false);
  expect(shouldDim({ ...live, error: "Storage full" })).toBe(false);
});
test("The viewfinder fits both axes in compact portrait and landscape layouts", () => {
  for (const [w, h] of [
    [320, 240],
    [820, 330],
    [390, 580],
  ]) {
    for (const landscape of [false, true]) {
      const size = viewfinder(w, h, 3 / 4, landscape);
      expect(size.width).toBeLessThanOrEqual(w);
      expect(size.height).toBeLessThanOrEqual(h);
      expect(size.width / size.height).toBeCloseTo(landscape ? 4 / 3 : 3 / 4);
    }
  }
});
