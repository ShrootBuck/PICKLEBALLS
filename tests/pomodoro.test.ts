import { describe, expect, test } from "bun:test";
import {
  createPomodoro,
  defaultPomodoroSettings,
  formatPomodoroTime,
  parsePomodoro,
  pomodoroRemaining,
  pomodoroSettingsSchema,
  pomodoroStorageKey,
  settlePomodoro,
  updatePomodoro,
} from "@/lib/pomodoro";

const minute = 60_000;
const start = (state = createPomodoro(), now = 1000, id = "round-1") =>
  updatePomodoro(state, { type: "start", id }, now);

describe("Pomodoro clock and session accounting", () => {
  test("uses 25/5/15, a long break every four completed rounds, and manual starts", () => {
    expect(defaultPomodoroSettings).toEqual({
      focus: 25,
      short: 5,
      long: 15,
      rounds: 4,
      sound: true,
      autoBreak: false,
    });
    let state = createPomodoro();
    for (let round = 1; round <= 4; round++) {
      state = start(state, round * 100 * minute, `round-${round}`);
      state = settlePomodoro(state, state.endsAt ?? 0);
      expect(state.mode).toBe(round === 4 ? "long" : "short");
      expect(state.remainingMs).toBe((round === 4 ? 15 : 5) * minute);
      expect(state.status).toBe("idle");
      expect(state.completedInCycle).toBe(round);
      state = start(state, (round * 100 + 30) * minute);
      state = settlePomodoro(state, state.endsAt ?? 0);
      expect(state.mode).toBe("focus");
    }
    expect(state.completedInCycle).toBe(0);
    expect(state.sessions).toHaveLength(4);
  });

  test("pause/resume excludes paused time and remains accurate after reload", () => {
    const running = start();
    const paused = updatePomodoro(
      running,
      { type: "pause" },
      1000 + 7 * minute,
    );
    expect(pomodoroRemaining(paused, 999999999)).toBe(18 * minute);
    const restored = parsePomodoro(JSON.stringify(paused));
    const resumed = start(restored, 100 * minute);
    expect(resumed.endsAt).toBe(118 * minute);
    expect(resumed.sessionId).toBe("round-1");
    const done = settlePomodoro(resumed, 120 * minute);
    expect(done.sessions[0]).toMatchObject({
      durationMs: 25 * minute,
      completedAt: 118 * minute,
    });
  });

  test("sleeping for days credits only one round, and completion is idempotent", () => {
    const running = start();
    const done = settlePomodoro(running, 30 * 24 * 60 * minute);
    expect(done.sessions).toHaveLength(1);
    expect(done.sessions[0].completedAt).toBe(running.endsAt ?? 0);
    expect(done.status).toBe("idle");
    expect(settlePomodoro(done, 31 * 24 * 60 * minute)).toBe(done);
  });

  test("auto breaks use the original deadline and never auto-start focus", () => {
    const initial = createPomodoro();
    initial.settings.autoBreak = true;
    const running = start(initial);
    const onBreak = settlePomodoro(running, 1000 + 26 * minute);
    expect(onBreak.mode).toBe("short");
    expect(onBreak.status).toBe("running");
    expect(pomodoroRemaining(onBreak, 1000 + 26 * minute)).toBe(4 * minute);
    const awake = settlePomodoro(running, 1000 + 900 * minute);
    expect(awake.mode).toBe("focus");
    expect(awake.status).toBe("idle");
    expect(awake.sessions).toHaveLength(1);
  });

  test("skip/reset/mode changes never credit unfinished work", () => {
    const running = start();
    for (const action of [
      { type: "skip" },
      { type: "reset" },
      { type: "mode", mode: "long" },
    ] as const) {
      const changed = updatePomodoro(running, action, 5 * minute);
      expect(changed.sessions).toHaveLength(0);
      expect(changed.completedInCycle).toBe(0);
      expect(changed.status).toBe("idle");
    }
  });

  test("late controls settle the finished phase instead of discarding the next", () => {
    const running = start();
    for (const type of ["pause", "skip", "reset", "start"] as const) {
      const done = updatePomodoro(running, { type, id: "late" }, 26 * minute);
      expect(done.mode).toBe("short");
      expect(done.sessions).toHaveLength(1);
      expect(done.status).toBe("idle");
    }
  });

  test("settings affect future rounds while preserving an active round and its credit", () => {
    const running = start();
    const changed = updatePomodoro(
      running,
      {
        type: "settings",
        settings: { ...defaultPomodoroSettings, focus: 50, short: 10 },
      },
      5 * minute,
    );
    expect(changed.endsAt).toBe(running.endsAt);
    expect(changed.durationMs).toBe(25 * minute);
    const done = settlePomodoro(changed, 26 * minute);
    expect(done.remainingMs).toBe(10 * minute);
    expect(done.sessions[0].durationMs).toBe(25 * minute);
    expect(
      updatePomodoro(done, { type: "skip" }, 27 * minute).remainingMs,
    ).toBe(50 * minute);
  });

  test("session labels stay attached to the round that started with them", () => {
    const state = updatePomodoro(
      createPomodoro(),
      { type: "label", label: "  Physics problem set  " },
      0,
    );
    const running = start(state);
    expect(
      updatePomodoro(running, { type: "label", label: "Different work" }, 1000),
    ).toBe(running);
    expect(settlePomodoro(running, 26 * minute).sessions[0].label).toBe(
      "Physics problem set",
    );
  });

  test("invalid storage and impossible running snapshots recover safely", () => {
    for (const raw of [
      null,
      "not JSON",
      "{}",
      JSON.stringify({ ...createPomodoro(), status: "running" }),
      JSON.stringify({ ...createPomodoro(), remainingMs: 999999999 }),
      JSON.stringify({ ...createPomodoro(), version: 9 }),
    ])
      expect(parsePomodoro(raw)).toEqual(createPomodoro());
    expect(
      pomodoroSettingsSchema.safeParse({ ...defaultPomodoroSettings, focus: 0 })
        .success,
    ).toBe(false);
    expect(
      pomodoroSettingsSchema.safeParse({
        ...defaultPomodoroSettings,
        focus: 1.5,
      }).success,
    ).toBe(false);
    expect(pomodoroStorageKey("alice")).not.toBe(pomodoroStorageKey("bob"));
  });

  test("countdown rounds up fractions without a negative display", () => {
    expect(formatPomodoroTime(25 * minute)).toBe("25:00");
    expect(formatPomodoroTime(59999)).toBe("01:00");
    expect(formatPomodoroTime(1)).toBe("00:01");
    expect(formatPomodoroTime(-1)).toBe("00:00");
  });
});
