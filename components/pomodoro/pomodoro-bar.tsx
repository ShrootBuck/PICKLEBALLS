"use client";

import { Pause, Play, Timer } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePomodoro } from "@/components/pomodoro/pomodoro-provider";
import { Button } from "@/components/ui/button";
import { formatPomodoroTime, pomodoroLabels } from "@/lib/pomodoro";

export function PomodoroBar() {
  const { state, remaining, ready, dispatch } = usePomodoro();
  const pathname = usePathname();
  if (
    !ready ||
    pathname === "/pomodoro" ||
    (state.status === "idle" && !state.notice)
  )
    return null;
  const running = state.status === "running";
  return (
    <section className="pomodoro-bar" aria-label="Pomodoro timer">
      <Timer className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <Link
        href="/pomodoro"
        className="min-w-0 flex-1"
        aria-label="Open Pomodoro timer"
      >
        <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
          {pomodoroLabels[state.mode]}
          <span className="tabular-nums">{formatPomodoroTime(remaining)}</span>
          {state.status === "paused" && (
            <span className="text-xs text-muted-foreground">Paused</span>
          )}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {state.notice
            ? `${pomodoroLabels[state.notice.mode]} complete`
            : state.label || "One thing at a time."}
        </span>
      </Link>
      <Button
        size="icon"
        variant="outline"
        aria-label={running ? "Pause Pomodoro" : "Start Pomodoro"}
        onClick={() =>
          dispatch(
            running
              ? { type: "pause" }
              : { type: "start", id: crypto.randomUUID() },
          )
        }
      >
        {running ? <Pause /> : <Play />}
      </Button>
      {state.status === "idle" && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => dispatch({ type: "dismiss" })}
        >
          Dismiss
        </Button>
      )}
    </section>
  );
}
