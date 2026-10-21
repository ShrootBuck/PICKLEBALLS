import { afterEach, expect, spyOn, test } from "bun:test";
import {
  installPresenceActivity,
  presenceIdleMs,
} from "@/lib/presence-activity";

const descriptors = ["window", "document"].map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

function setup() {
  let now = 1000;
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    visibilityState: "visible",
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: window,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: document,
  });
  const timers = new Map<number, { due: number; callback: () => void }>();
  let next = 0;
  const nowMock = spyOn(Date, "now").mockImplementation(() => now);
  const timeoutMock = spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    delay: number,
  ) => {
    timers.set(++next, { due: now + delay, callback });
    return next;
  }) as typeof setTimeout);
  const clearMock = spyOn(globalThis, "clearTimeout").mockImplementation(((
    id: number,
  ) => {
    timers.delete(id);
  }) as typeof clearTimeout);
  cleanups.push(() => {
    nowMock.mockRestore();
    timeoutMock.mockRestore();
    clearMock.mockRestore();
  });
  const sent: string[] = [];
  const activity = installPresenceActivity((status) => sent.push(status));
  cleanups.push(activity.dispose);
  return {
    activity,
    sent,
    window,
    document,
    advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...timers])
        if (timer.due <= now) {
          timers.delete(id);
          timer.callback();
        }
    },
    visibility(value: string) {
      document.visibilityState = value;
      document.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

test("five minutes without activity becomes idle and input restores online", () => {
  const env = setup();
  env.activity.ready(true);
  env.advance(presenceIdleMs - 1);
  expect(env.sent).toEqual(["online"]);
  env.advance(1);
  expect(env.sent).toEqual(["online", "idle"]);
  env.window.dispatchEvent(new Event("pointermove"));
  expect(env.sent).toEqual(["online", "idle", "online"]);
  env.advance(presenceIdleMs - 1);
  expect(env.sent.at(-1)).toBe("online");
});

test("background visibility is idle and returning is online, without sending every activity event", () => {
  const env = setup();
  env.activity.ready(true);
  for (let i = 0; i < 100; i++)
    env.window.dispatchEvent(new Event("pointermove"));
  env.visibility("hidden");
  env.window.dispatchEvent(new Event("keydown"));
  expect(env.sent).toEqual(["online", "idle"]);
  env.visibility("visible");
  expect(env.sent).toEqual(["online", "idle", "online"]);
});

test("old servers receive no unsupported commands and reconnects resend current automatic status", () => {
  const env = setup();
  env.activity.ready(false);
  env.visibility("hidden");
  expect(env.sent).toEqual([]);
  env.activity.ready(true);
  expect(env.sent).toEqual(["idle"]);
  env.activity.ready(false);
  env.visibility("visible");
  expect(env.sent).toEqual(["idle"]);
  env.activity.ready(true);
  expect(env.sent).toEqual(["idle", "online"]);
  env.activity.dispose();
  env.visibility("hidden");
  env.advance(presenceIdleMs);
  expect(env.sent).toEqual(["idle", "online"]);
});
