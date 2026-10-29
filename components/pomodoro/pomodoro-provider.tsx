"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "@/components/ui/toast";
import { captureClientEvent } from "@/lib/analytics/client";
import {
  createPomodoro,
  type PomodoroAction,
  type PomodoroState,
  parsePomodoro,
  pomodoroLabels,
  pomodoroRemaining,
  pomodoroStorageKey,
  updatePomodoro,
} from "@/lib/pomodoro";

type TimerContext = {
  state: PomodoroState;
  now: number;
  remaining: number;
  ready: boolean;
  persistent: boolean;
  dispatch: (action: PomodoroAction) => void;
};
const Context = createContext<TimerContext | null>(null);

export function PomodoroProvider({
  userId,
  children,
}: {
  userId: string;
  children: React.ReactNode;
}) {
  const [state, setState] = useState(createPomodoro);
  const [now, setNow] = useState(0);
  const [ready, setReady] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const current = useRef(state);
  const audio = useRef<AudioContext | null>(null);
  const alive = useRef(false);
  const tickPending = useRef(false);
  const storageAvailable = useRef(true);
  const soundedNotice = useRef<string | null>(null);
  const key = pomodoroStorageKey(userId);

  const apply = useCallback(
    (action: PomodoroAction) => {
      const expected = current.current;
      const operation = () => {
        if (!alive.current) return;
        let previous = current.current;
        try {
          const raw = storageAvailable.current
            ? localStorage.getItem(key)
            : null;
          if (raw !== null) previous = parsePomodoro(raw);
        } catch {
          storageAvailable.current = false;
          setPersistent(false);
        }
        const time = Date.now();
        const staleControl =
          ["start", "pause", "reset", "skip", "mode"].includes(action.type) &&
          (previous.sessionId !== expected.sessionId ||
            previous.mode !== expected.mode);
        const next = updatePomodoro(
          previous,
          staleControl ? { type: "tick" } : action,
          time,
        );
        current.current = next;
        setState(next);
        setNow(time);
        if (next === previous) return;
        if (!staleControl && action.type !== "tick")
          captureClientEvent(`pomodoro_${action.type}`, {
            mode: next.mode,
            status: next.status,
          });
        if (next.notice && next.notice.id !== previous.notice?.id)
          captureClientEvent("pomodoro_completed", {
            mode: next.notice.mode,
            $insert_id: next.notice.id,
          });
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          storageAvailable.current = false;
          setPersistent(false);
        }
        if (next.notice && next.notice.id !== previous.notice?.id) {
          toast.add({
            title: `${pomodoroLabels[next.notice.mode]} complete`,
            description:
              next.mode === "focus"
                ? "Ready for another round?"
                : "Time to step away and recharge.",
            type: "success",
          });
        }
      };
      // All tabs read the latest snapshot inside the same lock. Completing a
      // round in two tabs therefore credits it once.
      return navigator.locks
        ? navigator.locks.request(key, operation).catch(() => {
            if (alive.current) operation();
          })
        : Promise.resolve(operation());
    },
    [key],
  );

  useEffect(() => {
    alive.current = true;
    try {
      current.current = parsePomodoro(localStorage.getItem(key));
    } catch {
      storageAvailable.current = false;
      setPersistent(false);
      current.current = createPomodoro();
    }
    setState(current.current);
    setNow(Date.now());
    setReady(true);
    let lastPaint = Date.now();
    const tick = () => {
      const time = Date.now();
      if (current.current.status === "running" || time - lastPaint >= 60_000) {
        setNow(time);
        lastPaint = time;
      }
      if (
        current.current.status === "running" &&
        pomodoroRemaining(current.current, time) === 0 &&
        !tickPending.current
      ) {
        tickPending.current = true;
        void apply({ type: "tick" }).finally(() => {
          tickPending.current = false;
        });
      }
    };
    const sync = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      // A queued event can be older than a command just committed in this tab.
      try {
        current.current = parsePomodoro(localStorage.getItem(key));
      } catch {
        current.current = parsePomodoro(event.newValue);
      }
      setState(current.current);
      tick();
    };
    const interval = window.setInterval(tick, 500);
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", tick);
    document.addEventListener("visibilitychange", tick);
    tick();
    return () => {
      alive.current = false;
      clearInterval(interval);
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", tick);
      document.removeEventListener("visibilitychange", tick);
      void audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, [apply, key]);

  useEffect(() => {
    const notice = state.notice;
    const context = audio.current;
    if (
      !notice ||
      !state.settings.sound ||
      context?.state !== "running" ||
      soundedNotice.current === notice.id
    )
      return;
    soundedNotice.current = notice.id;
    // The tab which unlocked audio may differ from the one which completed
    // the timer. Let an audio-capable tab claim the chime separately.
    const alarmKey = `${key}:alarm`;
    const chime = () => {
      if (!alive.current || context.state !== "running") return;
      try {
        if (localStorage.getItem(alarmKey) === notice.id) return;
        localStorage.setItem(alarmKey, notice.id);
      } catch {
        /* Audio still works if browser storage is unavailable. */
      }
      for (const offset of [0, 0.22, 0.44]) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const start = context.currentTime + offset;
        oscillator.frequency.value = offset === 0.44 ? 880 : 660;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.21);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
        };
      }
    };
    if (navigator.locks)
      void navigator.locks.request(alarmKey, chime).catch(() => {});
    else chime();
  }, [key, state.notice, state.settings.sound]);

  function dispatch(action: PomodoroAction) {
    if (!ready) return;
    if (action.type === "start" && current.current.settings.sound) {
      try {
        audio.current ??= new AudioContext();
        void audio.current.resume().catch(() => {});
      } catch {
        /* Countdown and visual alerts work without audio support. */
      }
    }
    void apply(action);
  }

  return (
    <Context
      value={{
        state,
        now,
        remaining: pomodoroRemaining(state, now),
        ready,
        persistent,
        dispatch,
      }}
    >
      {children}
    </Context>
  );
}

export function usePomodoro() {
  const context = useContext(Context);
  if (!context) throw new Error("PomodoroProvider is required");
  return context;
}
