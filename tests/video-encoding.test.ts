import { expect, test } from "bun:test";
import { videoCeiling } from "@/lib/video-encoding";

const mbps = (value: number) => Math.round(value / 100_000) / 10;

test("published videos get a ceiling that grows with pixels and frame rate", () => {
  expect(mbps(videoCeiling({ width: 1280, height: 720 }, 30))).toBe(10);
  expect(mbps(videoCeiling({ width: 1920, height: 1080 }, 30))).toBe(10);
  expect(mbps(videoCeiling({ width: 1920, height: 1080 }, 60))).toBe(17.4);
  expect(mbps(videoCeiling({ width: 3840, height: 2160 }, 30))).toBe(34.8);
  // Rotation does not change the budget.
  expect(videoCeiling({ width: 2160, height: 3840 }, 30)).toBe(
    videoCeiling({ width: 3840, height: 2160 }, 30),
  );
});

test("the ceiling stays bounded at extreme sizes and frame rates", () => {
  expect(mbps(videoCeiling({ width: 3840, height: 2160 }, 60))).toBe(50);
  expect(mbps(videoCeiling({ width: 1920, height: 1080 }, 240))).toBe(17.4);
  expect(mbps(videoCeiling({ width: 320, height: 240 }, 0))).toBe(10);
});

test("renditions are budgeted for their own size", () => {
  const source = { width: 3840, height: 2160 };
  expect(mbps(videoCeiling(source, 30, { short: 1080 }))).toBe(8.7);
  expect(mbps(videoCeiling(source, 60, { short: 1080 }))).toBe(17.4);
  expect(mbps(videoCeiling(source, 30, { short: 720 }))).toBe(4);
  expect(mbps(videoCeiling(source, 60, { short: 720 }))).toBe(7.7);
  expect(
    mbps(videoCeiling({ width: 1080, height: 1920 }, 30, { short: 720 })),
  ).toBe(4);
});
