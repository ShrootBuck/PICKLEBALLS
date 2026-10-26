"use client";

import {
  Check,
  Coffee,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { usePomodoro } from "@/components/pomodoro/pomodoro-provider";
import { useViewerTimeZone } from "@/components/time-zone-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  defaultPomodoroSettings,
  formatPomodoroTime,
  type PomodoroAction,
  type PomodoroMode,
  pomodoroLabels,
  pomodoroModes,
} from "@/lib/pomodoro";
import { dateKey } from "@/lib/time";

function TimerSettings({ close }: { close: () => void }) {
  const { state, dispatch } = usePomodoro();
  const [settings, setSettings] = useState(state.settings);
  const fields = [
    { key: "focus", label: "Focus (minutes)", max: 120 },
    { key: "short", label: "Short break (minutes)", max: 60 },
    { key: "long", label: "Long break (minutes)", max: 60 },
    { key: "rounds", label: "Rounds before a long break", max: 12 },
  ] as const;
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        dispatch({ type: "settings", settings });
        close();
      }}
    >
      <DialogHeader>
        <DialogTitle>Timer settings</DialogTitle>
        <DialogDescription>
          Changes apply to your next session. A running or paused timer keeps
          its current length.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {fields.map(({ key, label, max }) => (
          <Field key={key}>
            <FieldLabel htmlFor={`pomodoro-${key}`}>{label}</FieldLabel>
            <Input
              id={`pomodoro-${key}`}
              type="number"
              inputMode="numeric"
              min={key === "rounds" ? 2 : 1}
              max={max}
              step={1}
              required
              value={Number.isNaN(settings[key]) ? "" : settings[key]}
              onChange={(event) =>
                setSettings({ ...settings, [key]: event.target.valueAsNumber })
              }
            />
          </Field>
        ))}
        <Field orientation="horizontal">
          <Checkbox
            id="pomodoro-auto-break"
            checked={settings.autoBreak}
            onCheckedChange={(autoBreak) =>
              setSettings({ ...settings, autoBreak })
            }
          />
          <FieldContent>
            <FieldLabel htmlFor="pomodoro-auto-break">
              Automatically start breaks
            </FieldLabel>
            <FieldDescription>
              Each focus round still waits for you to press Start.
            </FieldDescription>
          </FieldContent>
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id="pomodoro-sound"
            checked={settings.sound}
            onCheckedChange={(sound) => setSettings({ ...settings, sound })}
          />
          <FieldContent>
            <FieldLabel htmlFor="pomodoro-sound">Completion sound</FieldLabel>
            <FieldDescription>
              Keep the app open to hear the chime. Your device may silence it
              while asleep.
            </FieldDescription>
          </FieldContent>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setSettings({ ...defaultPomodoroSettings })}
        >
          Restore defaults
        </Button>
        <Button type="submit">Save settings</Button>
      </DialogFooter>
    </form>
  );
}

function FocusLabel() {
  const { state, ready, dispatch } = usePomodoro();
  const [draft, setDraft] = useState(state.label);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(state.label);
  }, [state.label]);
  return (
    <Field className="w-full" data-disabled={state.status !== "idle"}>
      <FieldLabel htmlFor="pomodoro-label">
        What are you focusing on?
      </FieldLabel>
      <Input
        id="pomodoro-label"
        placeholder="A chapter, a problem, a small next step..."
        maxLength={120}
        value={draft}
        disabled={!ready || state.status !== "idle"}
        onFocus={() => {
          editing.current = true;
        }}
        onBlur={() => {
          editing.current = false;
        }}
        onChange={(event) => {
          // Keep typing synchronous while cross-tab persistence waits for its lock.
          setDraft(event.target.value);
          dispatch({ type: "label", label: event.target.value });
        }}
      />
      <FieldDescription>
        Optional. Give your next round a name.
      </FieldDescription>
    </Field>
  );
}

export function PomodoroTimer() {
  const { state, now, remaining, ready, persistent, dispatch } = usePomodoro();
  const timeZone = useViewerTimeZone();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pending, setPending] = useState<{
    action: PomodoroAction;
    title: string;
    sessionId: string | null;
  } | null>(null);
  const running = state.status === "running";
  const focused = state.mode === "focus";
  const clock = formatPomodoroTime(remaining);
  const today = now ? dateKey(timeZone, new Date(now)) : "";
  const sessions = state.sessions.filter(
    (session) => dateKey(timeZone, new Date(session.completedAt)) === today,
  );
  const minutes = sessions.reduce(
    (sum, session) => sum + session.durationMs / 60_000,
    0,
  );
  const round = Math.min(
    state.settings.rounds,
    state.completedInCycle + (focused ? 1 : 0),
  );
  const progress = 1 - remaining / state.durationMs;

  useEffect(() => {
    const previous = document.title;
    return () => {
      document.title = previous;
    };
  }, []);
  useEffect(() => {
    if (ready)
      document.title = `${clock} ${pomodoroLabels[state.mode]} | Pickle Balls`;
  }, [clock, state.mode, ready]);

  function change(action: PomodoroAction, title: string) {
    if (state.status !== "idle")
      setPending({ action, title, sessionId: state.sessionId });
    else dispatch(action);
  }
  function selectMode(mode: PomodoroMode) {
    if (mode !== state.mode)
      change(
        { type: "mode", mode },
        `Switch to ${pomodoroLabels[mode].toLowerCase()}?`,
      );
  }

  return (
    <>
      <PageHeader
        title="Pomodoro"
        description="One thing at a time. Make room for a little focus."
        actions={
          <Button
            variant="outline"
            disabled={!ready}
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 data-icon="inline-start" />
            Timer settings
          </Button>
        }
      />
      {!persistent && (
        <Alert variant="destructive">
          <AlertTitle>Browser storage is unavailable</AlertTitle>
          <AlertDescription>
            Your timer works here, but it may not survive a reload.
          </AlertDescription>
        </Alert>
      )}
      <div className="pomodoro-layout" aria-busy={!ready}>
        <Card className="pomodoro-main">
          <CardHeader className="hidden sm:grid">
            <CardTitle>
              {focused ? "Time to focus" : "Take a breather"}
            </CardTitle>
            <CardDescription>
              {focused
                ? "Pick one thing, start the clock, and settle in."
                : "Stretch, get some water, or give your eyes a rest."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-6">
            <ToggleGroup
              aria-label="Timer mode"
              value={[state.mode]}
              onValueChange={(value) => {
                if (value[0]) selectMode(value[0] as PomodoroMode);
              }}
              variant="outline"
              spacing={0}
              className="w-full"
            >
              {pomodoroModes.map((mode) => (
                <ToggleGroupItem
                  key={mode}
                  value={mode}
                  disabled={!ready}
                  className="flex-1"
                >
                  {pomodoroLabels[mode]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <div className="pomodoro-clock">
              <svg
                viewBox="0 0 300 300"
                aria-hidden="true"
                className="pomodoro-ring"
              >
                <circle
                  cx="150"
                  cy="150"
                  r="142"
                  className="pomodoro-ring-track"
                />
                <circle
                  cx="150"
                  cy="150"
                  r="142"
                  pathLength="100"
                  strokeDasharray="100"
                  strokeDashoffset={100 - progress * 100}
                  className="pomodoro-ring-progress"
                />
              </svg>
              <div className="pomodoro-clock-content">
                <span className="pomodoro-phase">
                  {focused ? (
                    <Timer aria-hidden="true" />
                  ) : (
                    <Coffee aria-hidden="true" />
                  )}
                  {pomodoroLabels[state.mode]}
                </span>
                <div
                  role="timer"
                  aria-label={`${pomodoroLabels[state.mode]} time remaining`}
                  aria-live="off"
                  className="pomodoro-digits"
                >
                  {clock}
                </div>
                <span className="text-sm text-muted-foreground">
                  {!ready
                    ? "Loading timer..."
                    : running
                      ? "You've got this."
                      : state.status === "paused"
                        ? "Paused. Take your time."
                        : "Ready when you are."}
                </span>
              </div>
            </div>
            <div className="flex w-full max-w-sm flex-col gap-4">
              <Button
                size="lg"
                disabled={!ready}
                onClick={() =>
                  dispatch(
                    running
                      ? { type: "pause" }
                      : { type: "start", id: crypto.randomUUID() },
                  )
                }
              >
                {running ? (
                  <Pause data-icon="inline-start" />
                ) : (
                  <Play data-icon="inline-start" />
                )}
                {running
                  ? "Pause"
                  : state.status === "paused"
                    ? "Resume"
                    : `Start ${focused ? "focus" : "break"}`}
              </Button>
              <div className="flex items-center justify-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!ready || state.status === "idle"}
                  onClick={() =>
                    change({ type: "reset" }, "Reset this session?")
                  }
                >
                  <RotateCcw data-icon="inline-start" />
                  Reset
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!ready}
                  onClick={() =>
                    change(
                      { type: "skip" },
                      `Skip this ${focused ? "focus round" : "break"}?`,
                    )
                  }
                >
                  <SkipForward data-icon="inline-start" />
                  Skip
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!ready}
                  aria-label={
                    state.settings.sound
                      ? "Mute completion sound"
                      : "Enable completion sound"
                  }
                  onClick={() =>
                    dispatch({
                      type: "settings",
                      settings: {
                        ...state.settings,
                        sound: !state.settings.sound,
                      },
                    })
                  }
                >
                  {state.settings.sound ? <Volume2 /> : <VolumeX />}
                </Button>
              </div>
            </div>
            {state.notice && (
              <Alert className="w-full">
                <Check />
                <AlertTitle>
                  {pomodoroLabels[state.notice.mode]} complete.
                </AlertTitle>
                <AlertDescription>
                  {focused
                    ? "Ready for another round?"
                    : running
                      ? "Your break has started."
                      : "Your break is ready when you are."}
                </AlertDescription>
              </Alert>
            )}
            <FocusLabel />
          </CardContent>
          <CardFooter className="justify-between gap-3">
            <span className="text-sm text-muted-foreground">
              {focused
                ? `Round ${round}`
                : `${state.completedInCycle} completed`}{" "}
              of {state.settings.rounds}
            </span>
            <div
              className="pomodoro-rounds"
              role="img"
              aria-label={`${state.completedInCycle} of ${state.settings.rounds} rounds complete`}
            >
              {Array.from({ length: state.settings.rounds }, (_, i) => (
                <span
                  key={`round-${i + 1}`}
                  data-complete={i < state.completedInCycle || undefined}
                />
              ))}
            </div>
          </CardFooter>
        </Card>
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Today's focus</CardTitle>
              <CardDescription>Small sessions add up.</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="pomodoro-stats">
                <div>
                  <dd>{sessions.length}</dd>
                  <dt>Rounds finished</dt>
                </div>
                <div>
                  <dd>
                    {minutes}
                    <span> min</span>
                  </dd>
                  <dt>Focused time</dt>
                </div>
              </dl>
            </CardContent>
            <CardFooter>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Only completed focus rounds count. Your timer and recent history
                stay private in this browser.
              </p>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Your rhythm</CardTitle>
              <CardDescription>
                A little structure, plenty of breathing room.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="pomodoro-rhythm">
                <li>
                  <Timer aria-hidden="true" />
                  <span>Focus on one thing</span>
                  <strong>{state.settings.focus} min</strong>
                </li>
                <li>
                  <Coffee aria-hidden="true" />
                  <span>Take a short break</span>
                  <strong>{state.settings.short} min</strong>
                </li>
                <li>
                  <Coffee aria-hidden="true" />
                  <span>Long break every {state.settings.rounds} rounds</span>
                  <strong>{state.settings.long} min</strong>
                </li>
              </ol>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Finished today</CardTitle>
              <CardDescription>
                Your completed rounds, in your local time.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {sessions.length ? (
                <ul className="pomodoro-sessions">
                  {[...sessions]
                    .sort((a, b) => b.completedAt - a.completedAt)
                    .map((session) => (
                      <li key={session.id}>
                        <Check
                          className="size-4 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-medium">
                            {session.label || "Focus session"}
                          </p>
                          <time
                            className="text-xs text-muted-foreground"
                            dateTime={new Date(
                              session.completedAt,
                            ).toISOString()}
                          >
                            {new Intl.DateTimeFormat(undefined, {
                              hour: "numeric",
                              minute: "2-digit",
                              timeZone,
                            }).format(session.completedAt)}
                          </time>
                        </div>
                        <Badge variant="secondary">
                          {session.durationMs / 60_000} min
                        </Badge>
                      </li>
                    ))}
                </ul>
              ) : (
                <Empty className="px-0 py-5">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Timer />
                    </EmptyMedia>
                    <EmptyTitle>A fresh start</EmptyTitle>
                    <EmptyDescription>
                      Finish your first focus round. It'll land right here.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          {settingsOpen && (
            <TimerSettings close={() => setSettingsOpen(false)} />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(pending)}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pending?.title}</DialogTitle>
            <DialogDescription>
              This ends the current timer. An unfinished focus round won't be
              added to your history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>
              Keep going
            </Button>
            <Button
              onClick={() => {
                if (pending && pending.sessionId === state.sessionId)
                  dispatch(pending.action);
                setPending(null);
              }}
            >
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
