import { z } from "zod";

export const pomodoroModes = ["focus", "short", "long"] as const;
export type PomodoroMode = (typeof pomodoroModes)[number];
export const pomodoroLabels: Record<PomodoroMode, string> = {
  focus: "Focus",
  short: "Short break",
  long: "Long break",
};

export const pomodoroSettingsSchema = z.object({
  focus: z.number().int().min(1).max(120),
  short: z.number().int().min(1).max(60),
  long: z.number().int().min(1).max(60),
  rounds: z.number().int().min(2).max(12),
  sound: z.boolean(),
  autoBreak: z.boolean(),
});
export type PomodoroSettings = z.infer<typeof pomodoroSettingsSchema>;
export const defaultPomodoroSettings: PomodoroSettings = {
  focus: 25,
  short: 5,
  long: 15,
  rounds: 4,
  sound: true,
  autoBreak: false,
};

const timestamp = z.number().int().min(0).max(8_640_000_000_000_000);
const sessionSchema = z.object({
  id: z.string().max(100),
  label: z.string().max(120),
  durationMs: z
    .number()
    .int()
    .min(60_000)
    .max(120 * 60_000),
  completedAt: timestamp,
});
const stateSchema = z.object({
  version: z.literal(1),
  settings: pomodoroSettingsSchema,
  mode: z.enum(pomodoroModes),
  status: z.enum(["idle", "running", "paused"]),
  durationMs: z
    .number()
    .int()
    .min(60_000)
    .max(120 * 60_000),
  remainingMs: z
    .number()
    .min(0)
    .max(120 * 60_000),
  endsAt: timestamp.nullable(),
  sessionId: z.string().max(100).nullable(),
  label: z.string().max(120),
  completedInCycle: z.number().int().min(0).max(12),
  sessions: z.array(sessionSchema).max(500),
  notice: z
    .object({ id: z.string().max(100), mode: z.enum(pomodoroModes) })
    .nullable(),
});
export type PomodoroState = z.infer<typeof stateSchema>;
export type PomodoroAction =
  | { type: "start"; id: string }
  | { type: "pause" }
  | { type: "reset" }
  | { type: "skip" }
  | { type: "mode"; mode: PomodoroMode }
  | { type: "label"; label: string }
  | { type: "settings"; settings: PomodoroSettings }
  | { type: "dismiss" }
  | { type: "tick" };

export const pomodoroStorageKey = (userId: string) =>
  `pb:pomodoro:v1:${userId}`;

export function createPomodoro(): PomodoroState {
  return {
    version: 1,
    settings: { ...defaultPomodoroSettings },
    mode: "focus",
    status: "idle",
    durationMs: defaultPomodoroSettings.focus * 60_000,
    remainingMs: defaultPomodoroSettings.focus * 60_000,
    endsAt: null,
    sessionId: null,
    label: "",
    completedInCycle: 0,
    sessions: [],
    notice: null,
  };
}

export function parsePomodoro(raw: string | null): PomodoroState {
  try {
    const result = stateSchema.safeParse(JSON.parse(raw ?? "null"));
    if (result.success) {
      const s = result.data;
      if (
        s.remainingMs <= s.durationMs &&
        (s.status === "running"
          ? s.endsAt !== null && s.sessionId !== null
          : s.endsAt === null) &&
        (s.status !== "paused" || s.sessionId !== null)
      )
        return s;
    }
  } catch {
    /* Invalid or old storage starts a fresh timer. */
  }
  return createPomodoro();
}

export function pomodoroRemaining(state: PomodoroState, now: number) {
  return state.status === "running" && state.endsAt !== null
    ? Math.min(state.durationMs, Math.max(0, state.endsAt - now))
    : state.remainingMs;
}

export function formatPomodoroTime(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}

function phase(state: PomodoroState, mode: PomodoroMode): PomodoroState {
  const durationMs = state.settings[mode] * 60_000;
  return {
    ...state,
    mode,
    status: "idle",
    durationMs,
    remainingMs: durationMs,
    endsAt: null,
    sessionId: null,
  };
}

// Deadlines survive suspended tabs. Only a focus round explicitly started by
// the user can earn credit; waking up never invents a chain of work sessions.
export function settlePomodoro(
  state: PomodoroState,
  now: number,
): PomodoroState {
  if (state.status !== "running" || state.endsAt === null || state.endsAt > now)
    return state;
  const completedAt = state.endsAt;
  const notice = {
    id: state.sessionId ?? String(completedAt),
    mode: state.mode,
  };
  if (state.mode !== "focus") {
    return phase(
      {
        ...state,
        notice,
        completedInCycle: state.mode === "long" ? 0 : state.completedInCycle,
      },
      "focus",
    );
  }
  const completedInCycle = state.completedInCycle + 1;
  const mode = completedInCycle >= state.settings.rounds ? "long" : "short";
  const session = {
    id: notice.id,
    label: state.label.trim(),
    durationMs: state.durationMs,
    completedAt,
  };
  let next = phase(
    {
      ...state,
      notice,
      completedInCycle: Math.min(12, completedInCycle),
      sessions: [...state.sessions, session].slice(-500),
    },
    mode,
  );
  if (state.settings.autoBreak) {
    next = {
      ...next,
      status: "running",
      sessionId: `${notice.id}:break`,
      endsAt: completedAt + next.durationMs,
    };
    // An automatic break may also have elapsed while the browser was asleep.
    return settlePomodoro(next, now);
  }
  return next;
}

export function updatePomodoro(
  state: PomodoroState,
  action: PomodoroAction,
  now: number,
): PomodoroState {
  const current = settlePomodoro(state, now);
  // A late click intended for the elapsed phase must not reset/skip its successor.
  if (
    current !== state &&
    ["pause", "reset", "skip", "start", "mode"].includes(action.type)
  )
    return current;
  switch (action.type) {
    case "tick":
      return current;
    case "start":
      return current.status === "running"
        ? current
        : {
            ...current,
            status: "running",
            sessionId: current.sessionId ?? action.id,
            endsAt: now + current.remainingMs,
            notice: null,
          };
    case "pause":
      return current.status !== "running"
        ? current
        : {
            ...current,
            status: "paused",
            remainingMs: pomodoroRemaining(current, now),
            endsAt: null,
          };
    case "reset":
      return phase({ ...current, notice: null }, current.mode);
    case "skip":
      return phase(
        {
          ...current,
          notice: null,
          completedInCycle:
            current.mode === "long" ? 0 : current.completedInCycle,
        },
        current.mode === "focus"
          ? current.completedInCycle >= current.settings.rounds
            ? "long"
            : "short"
          : "focus",
      );
    case "mode":
      return phase(
        {
          ...current,
          notice: null,
          completedInCycle:
            current.mode === "long" && action.mode !== "long"
              ? 0
              : current.completedInCycle,
        },
        action.mode,
      );
    case "label":
      return current.status === "idle"
        ? { ...current, label: action.label.slice(0, 120) }
        : current;
    case "settings": {
      const parsed = pomodoroSettingsSchema.safeParse(action.settings);
      if (!parsed.success) return current;
      const next = { ...current, settings: parsed.data };
      return current.status === "idle" ? phase(next, current.mode) : next;
    }
    case "dismiss":
      return { ...current, notice: null };
  }
}
