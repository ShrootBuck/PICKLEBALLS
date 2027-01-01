import { expect, test } from "bun:test";
import { createVideoViewport } from "../src/ui/video-viewport";

test("only the most centered eligible video autoplays, and scrolling away clears it", () => {
  const viewport = createVideoViewport(() => 800);
  let top = 0;
  let first = false;
  let second = false;
  viewport.observe(
    { measureInWindow: (cb) => cb(0, top, 300, 400) },
    (value) => {
      first = value;
    },
  );
  const remove = viewport.observe(
    { measureInWindow: (cb) => cb(0, top + 350, 300, 400) },
    (value) => {
      second = value;
    },
  );
  expect([first, second]).toEqual([false, true]);
  remove();
  expect(first).toBe(true);
  top = -141;
  viewport.update();
  expect(first).toBe(false);
});

test("late measurements cannot restart a video after scrolling", () => {
  const viewport = createVideoViewport(() => 800);
  const pending: ((y: number) => void)[] = [];
  let selected = false;
  viewport.observe(
    {
      measureInWindow: (cb) => {
        pending.push((y) => cb(0, y, 300, 400));
      },
    },
    (value) => {
      selected = value;
    },
  );
  viewport.update();
  pending[1](900);
  pending[0](200);
  expect(selected).toBe(false);
});
