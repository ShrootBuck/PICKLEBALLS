import { expect, test } from "bun:test";
import type {
  EditSpec,
  RecorderStatus,
  RecordingSummary,
} from "../modules/pickle-timelapse";
import { CameraSession, captureControls } from "../src/data/camera-session";
import {
  clock,
  formatDuration,
  outputSeconds,
  speedChoices,
  startingSpec,
  viewfinder,
} from "../src/data/capture";

const ready: RecorderStatus = {
  state: "previewing",
  activeSeconds: 0,
  interrupted: false,
  interval: 0.5,
  frames: 0,
};
const recording: RecorderStatus = {
  ...ready,
  state: "recording",
  sessionId: "a",
  frames: 2,
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
function setup() {
  const log: string[] = [];
  const native = {
    async startRecording() {
      log.push("start");
    },
    async setPaused(paused: boolean) {
      log.push(paused ? "pause" : "resume");
    },
    async cancelRecording() {
      log.push("cancel");
    },
    async stopRecording() {
      log.push("stop");
      return { frames: 2 } as RecordingSummary;
    },
    async stopPreview() {
      log.push("release");
    },
  };
  const camera = new CameraSession(
    native,
    () => {},
    (error) => log.push(error),
  );
  const start = () => camera.start(() => ({ id: "a", uri: "a/" }), 0.5, 1200);
  camera.receive(ready);
  return { camera, native, log, start };
}

test("rapid shutter taps, delayed status and an early pause cannot strand a one-frame take", async () => {
  const { camera, start, log } = setup();
  start();
  start();
  camera.receive({ ...recording, frames: 1 });
  await tick();
  camera.pause(true);
  camera.save(() => log.push("saved"));
  camera.receive({ ...recording, sessionId: "old" });
  expect(camera.state.status?.frames).toBe(1);
  camera.receive(recording);
  camera.save((id) => log.push(`saved ${id}`));
  camera.receive(ready);
  camera.discard(() => log.push("removed"));
  camera.save(() => log.push("saved twice"));
  start();
  expect(captureControls(camera.state).canStart).toBe(false);
  await tick();
  camera.receive(recording);
  expect(log).toEqual(["start", "stop", "saved a"]);
  expect(captureControls(camera.state).canStart).toBe(true);
});

test("pause, resume and discard wait for the camera, including a delayed cancel", async () => {
  const { camera, native, start, log } = setup();
  start();
  await tick();
  camera.receive(recording);
  camera.pause(true);
  camera.pause(true);
  camera.receive({ ...recording, state: "paused" });
  await tick();
  camera.pause(true);
  camera.pause(false);
  camera.receive(recording);
  await tick();
  const cancel = Promise.withResolvers<void>();
  native.cancelRecording = () => cancel.promise;
  camera.discard((id) => log.push(`removed ${id}`));
  camera.pause(true);
  expect(log).toEqual(["start", "pause", "resume"]);
  cancel.resolve();
  await tick();
  expect(log.at(-1)).toBe("removed a");
  expect(camera.activeId).toBeNull();
});

test("leaving mid-start finalizes the draft before another camera can open", async () => {
  const { camera, native, start, log } = setup();
  const opening = Promise.withResolvers<void>();
  native.startRecording = () => opening.promise;
  start();
  camera.release();
  camera.release();
  const next = setup();
  next.camera.open(async () => {
    log.push("open");
  });
  await tick();
  expect(log).toEqual([]);
  opening.resolve();
  await tick();
  expect(log).toEqual(["stop", "release", "open"]);
});

test("a failed camera command unlocks the controls and a pending save finishes exactly once", async () => {
  const { camera, native, start, log } = setup();
  start();
  await tick();
  camera.receive(recording);
  native.setPaused = () => {
    throw new Error("Camera busy");
  };
  camera.pause(true);
  expect(captureControls(camera.state).canSave).toBe(true);
  const finishing = Promise.withResolvers<RecordingSummary>();
  native.stopRecording = () => {
    log.push("stop");
    return finishing.promise;
  };
  camera.save(() => log.push("saved"));
  camera.release();
  camera.receive(ready);
  await tick();
  expect(log).toEqual(["start", "Camera busy", "stop"]);
  finishing.resolve({ frames: 2 } as RecordingSummary);
  await tick();
  expect(log).toEqual(["start", "Camera busy", "stop", "saved", "release"]);
});

test("the camera and editor fit the export crop after rotation", () => {
  expect(viewfinder(360, 720, 9 / 16, false)).toEqual({
    width: 360,
    height: 640,
  });
  expect(viewfinder(720, 360, 9 / 16, true)).toEqual({
    width: 640,
    height: 360,
  });
  expect(viewfinder(0, 0, 9 / 16, false)).toEqual({ width: 0, height: 0 });
});

test("an interrupted or failed session can still save surviving frames", async () => {
  const { camera, native, start, log } = setup();
  native.startRecording = async () => {
    throw new Error("Camera unavailable");
  };
  start();
  await tick();
  expect(camera.activeId).toBeNull();
  native.startRecording = async () => {};
  start();
  await tick();
  camera.receive({ ...recording, interrupted: true });
  expect(captureControls(camera.state)).toMatchObject({
    canPause: false,
    canSave: true,
  });
  camera.receive({ ...recording, error: "No space" });
  camera.pause(true);
  native.stopRecording = async () => {
    throw new Error("Write failed");
  };
  camera.save(() => log.push("saved"));
  await tick();
  expect(log).toEqual(["Camera unavailable", "Write failed"]);
  expect(captureControls(camera.state).canStart).toBe(true);
});

test("speed controls offer distinct output times and retain older preferences", () => {
  for (const active of [
    0.7, 1, 2, 5.3, 12, 29.9, 30, 59.99, 500, 1500, 36_000, 172_800,
  ]) {
    for (const preferred of [1, 2, 5, 30, 60, 120, 300, 600]) {
      const { value, options } = speedChoices(active, preferred);
      const duration = (speed: number) =>
        formatDuration(
          outputSeconds(
            { lengthMode: "speed", speed, targetSeconds: 1 },
            active,
          ),
        );
      expect(options.some((o) => o.value === value)).toBe(true);
      expect(duration(Number(value))).toBe(duration(preferred));
      expect(new Set(options.map((o) => duration(Number(o.value)))).size).toBe(
        options.length,
      );
    }
  }
  const spec = { lengthMode: "fit", targetSeconds: 15 } as EditSpec;
  expect(startingSpec(spec, 10).targetSeconds).toBe(1);
  expect(startingSpec(spec, 225).targetSeconds).toBe(15);
  expect(clock(3662.9)).toBe("1:01:02");
});
