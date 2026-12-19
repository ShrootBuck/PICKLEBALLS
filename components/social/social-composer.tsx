"use client";

import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ClipboardList,
  Flame,
  MessageCircle,
  Moon,
  Plus,
  Smartphone,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { MediaPicker } from "@/components/media/media-picker";
import {
  UploadStatus,
  useUploadStatus,
} from "@/components/media/upload-status";
import { MentionTextarea } from "@/components/mentions/mention-textarea";
import { ScreenTimeUpload } from "@/components/screen-time/upload";
import { SleepSheet } from "@/components/sleep/controls";
import { MoodCheckInSheet } from "@/components/social/mood-check-in";
import { useSocial } from "@/components/social/social-provider";
import { TaskRepeatPicker } from "@/components/social/task-repeat-picker";
import { useTimeZone } from "@/components/time-zone-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Empty,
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { appFetch, holdAppRefresh } from "@/lib/app-refresh";
import { uploadMedia } from "@/lib/media-upload";
import { newStreakEvent, newStreakHref } from "@/lib/navigation";
import { isScheduledDay, nextScheduledDay } from "@/lib/recurring-task-policy";
import { latestScreenTimeWeek, screenTimeWeekLabel } from "@/lib/screen-time";
import type { SocialRecurringTask, SocialTask } from "@/lib/social-types";
import { formatDayShort } from "@/lib/time";

type Mode = "choose" | "task" | "proof" | "check-in" | "screen-time" | "sleep";
export type ComposerRequest = {
  mode: Mode;
  // The member's current weekly average, when the caller already knows it.
  screenTimeAverage?: number | null;
  task?: SocialTask;
  // Edits the repeat itself, not one day's task.
  repeat?: SocialRecurringTask;
};
export type ComposerDraft = {
  title: string;
  dueDay: string;
  weekdays: number[];
  startToday: boolean;
  files: File[];
  note: string;
  step: "media" | "details";
  uploadedIds: string[] | null;
};

type ComposerProps = {
  request: ComposerRequest;
  tasks: SocialTask[];
  circleId: string;
  day: string;
  onClose: () => void;
  draft?: ComposerDraft;
  onSaveDraft: (draft: ComposerDraft) => void;
  onDiscardDraft: () => void;
  onRequestChange: (request: ComposerRequest) => void;
  draftKey: string;
};

export function SocialComposer(props: ComposerProps) {
  const mode = props.request.mode;
  const task = props.request.task ?? null;
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(true);
  const [taskCount, setTaskCount] = useState(0);
  if (mode === "check-in") return <MoodCheckInSheet onClose={props.onClose} />;
  if (mode === "sleep")
    return (
      <SleepSheet
        key={`${props.circleId}:${props.day}`}
        onClose={props.onClose}
      />
    );
  if (mode === "screen-time")
    return (
      <ScreenTimeSheet
        average={props.request.screenTimeAverage ?? null}
        onClose={props.onClose}
        onBack={() => props.onRequestChange({ mode: "choose" })}
      />
    );
  const heading = {
    choose: "What’s happening?",
    task: props.request.repeat
      ? "Edit repeating task"
      : task
        ? "Edit your task"
        : "Make a commitment",
    proof: task?.proof ? "Another look. Better proof." : "Show the work",
  }[mode];
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) setOpen(false);
      }}
      // Unmount only after the exit transition completes.
      onOpenChangeComplete={(next) => {
        if (!next) props.onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="social-composer"
        overlayClassName="social-composer-overlay"
        data-mode={mode}
        showCloseButton={!pending}
      >
        <SheetHeader>
          <SheetTitle>{heading}</SheetTitle>
          {(mode === "task" || mode === "proof") && (
            <SheetDescription>
              {mode === "task"
                ? props.request.repeat
                  ? "Changes start tomorrow. Today’s task stays as it is."
                  : "Submit proof by the task deadline. Reviews have no deadline."
                : (task?.title ?? "Pick the task you finished.")}
            </SheetDescription>
          )}
        </SheetHeader>
        <ComposerForm
          key={`${props.draftKey}:${taskCount}`}
          {...props}
          onClose={() => setOpen(false)}
          onCreateAnother={() => {
            props.onRequestChange({ mode: "task" });
            setTaskCount((count) => count + 1);
          }}
          pending={pending}
          setPending={setPending}
        />
      </SheetContent>
    </Sheet>
  );
}

function ScreenTimeSheet({
  average,
  onClose,
  onBack,
}: {
  average: number | null;
  onClose: () => void;
  onBack: () => void;
}) {
  const { viewer, circleId } = useSocial();
  const timeZone = useTimeZone();
  const router = useRouter();
  const [week] = useState(() => latestScreenTimeWeek(timeZone));
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) setOpen(false);
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="social-composer"
        overlayClassName="social-composer-overlay"
        data-mode="screen-time"
        showCloseButton={!busy}
      >
        <SheetHeader>
          <SheetTitle>Post screen time</SheetTitle>
          <SheetDescription>{screenTimeWeekLabel(week)}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 overflow-y-auto px-5 pb-4">
          <ScreenTimeUpload
            weekStart={week}
            userId={viewer.id}
            circleId={circleId}
            submittedAverage={average}
            onBusyChange={setBusy}
            onSaved={() => {
              setOpen(false);
              toast.add({
                title: "Screen time posted. Your friends can review it.",
                type: "success",
              });
              router.push("/");
            }}
          />
        </div>
        <SheetFooter className="flex-row">
          <Button variant="outline" disabled={busy} onClick={onBack}>
            <ArrowLeft data-icon="inline-start" />
            Back
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ComposerForm({
  request,
  tasks,
  circleId,
  day,
  onClose,
  draft,
  onSaveDraft,
  onDiscardDraft,
  onRequestChange: changeRequest,
  pending,
  setPending,
  onCreateAnother,
}: ComposerProps & {
  pending: boolean;
  setPending: (pending: boolean) => void;
  onCreateAnother: () => void;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const onRequestChange = (next: ComposerRequest) => changeRequest(next);
  const mode = request.mode;
  const task = request.task ?? null;
  const repeat = request.mode === "task" ? (request.repeat ?? null) : null;
  const [title, setTitle] = useState(
    draft?.title ??
      (request.mode === "task"
        ? (repeat?.title ?? request.task?.title ?? "")
        : ""),
  );
  const zone = useTimeZone();
  const [dueDay, setDueDay] = useState(draft?.dueDay ?? "");
  const [weekdays, setWeekdays] = useState<number[]>(
    draft?.weekdays ?? repeat?.weekdays ?? [],
  );
  const [startToday, setStartToday] = useState(draft?.startToday ?? true);
  // Only a new repeat can add today's task. Edits always start tomorrow.
  const repeating = mode === "task" && !task && weekdays.length > 0;
  const canStartToday = repeating && !repeat && isScheduledDay(weekdays, day);
  const [files, setFiles] = useState<File[]>(draft?.files ?? []);
  const [note, setNote] = useState(draft?.note ?? "");
  const [step, setStep] = useState<"media" | "details">(draft?.step ?? "media");
  // biome-ignore lint/correctness/useExhaustiveDependencies: Each proof step needs a fresh scroll and focus position.
  useLayoutEffect(() => {
    // The footer stays mounted between proof steps, so focus would otherwise
    // remain on Back (or disappear with Next) instead of entering the new form.
    const form = formRef.current;
    if (form && !form.contains(document.activeElement))
      form.focus({ preventScroll: true });
    form?.scrollTo({ top: 0 });
  }, [step]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const [uploadStatus, setUploadStatus, uploadPercent] = useUploadStatus();
  const [uploadedIds, setUploadedIds] = useState<string[] | null>(
    draft?.uploadedIds ?? null,
  );
  const submitted = useRef(false);
  useLayoutEffect(() => {
    if (!submitted.current)
      onSaveDraft({
        title,
        dueDay,
        weekdays,
        startToday,
        files,
        note,
        step,
        uploadedIds,
      });
  }, [
    title,
    dueDay,
    weekdays,
    startToday,
    files,
    note,
    step,
    uploadedIds,
    onSaveDraft,
  ]);
  const eligible = tasks.filter(
    (item) =>
      item.status !== "MISSED" &&
      (new Date(item.dueAt).getTime() > Date.now() ||
        !!item.proofSubmittedAt) &&
      (!item.proof || item.proof.reviewStatus === "CHALLENGED"),
  );
  const ready =
    mode === "task" || (mode === "proof" && task && step === "details");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const createAnother =
      mode === "task" &&
      !task &&
      !repeat &&
      submitter instanceof HTMLButtonElement &&
      submitter.value === "create-another";
    if (mode === "task" && !title.trim()) {
      setError("Give your task a title.");
      return;
    }
    setError(null);
    setPending(true);
    const release = holdAppRefresh();
    try {
      let response: Response;
      if (repeating) {
        response = await appFetch(
          repeat
            ? `/api/commitments/recurring/${repeat.id}`
            : "/api/commitments/recurring",
          {
            method: repeat ? "PATCH" : "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title,
              weekdays,
              circleId,
              ...(repeat ? {} : { startToday: canStartToday && startToday }),
            }),
          },
        );
      } else if (mode === "task") {
        response = await appFetch(
          task ? `/api/commitments/${task.id}` : "/api/commitments",
          {
            method: task ? "PATCH" : "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title,
              circleId,
              ...(!task && dueDay ? { dueDay } : {}),
            }),
          },
        );
      } else {
        if (!task || !files.length)
          throw new Error("Choose a task and attach your proof first.");
        const mediaIds =
          uploadedIds ??
          (await uploadMedia(files, setUploadStatus, {
            deferProcessing: true,
          }));
        setUploadedIds(mediaIds);
        response = await appFetch(`/api/commitments/${task.id}/proof`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            mediaIds,
            note,
          }),
        });
      }
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error ?? "Could not save. Try again.");
      submitted.current = true;
      onDiscardDraft();
      release();
      if (data.pending) {
        onClose();
        window.dispatchEvent(new Event("pb:media-pending"));
        toast.add({
          title: "Upload complete",
          description:
            "You can leave now. We’ll post your proof when the video is ready.",
          type: "info",
        });
        router.push("/");
        return;
      }
      if (createAnother) onCreateAnother();
      else onClose();
      const firstDay =
        repeating && !repeat && !data.startedToday
          ? nextScheduledDay(weekdays, day)
          : null;
      toast.add({
        title: repeating
          ? "Repeating task saved."
          : mode === "task"
            ? "Task saved."
            : mode === "proof"
              ? "Proof posted. Your friends can review it."
              : "Check-in posted.",
        ...(repeating && !repeat
          ? {
              description: data.startedToday
                ? "Today’s task is on your list."
                : firstDay
                  ? `The first one arrives ${formatDayShort(firstDay)}.`
                  : undefined,
            }
          : {}),
        type: "success",
      });
      if (!createAnother) router.push("/");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not reach the server. Try again.",
      );
    } finally {
      setPending(false);
      release();
    }
  }

  return (
    <>
      <form
        data-unload-managed
        ref={formRef}
        tabIndex={-1}
        id="social-composer-form"
        onSubmit={submit}
        aria-busy={pending}
        className="min-h-0 overflow-y-auto px-5 pb-4 outline-none"
      >
        {mode === "choose" && (
          <div className="composer-action-list flex flex-col gap-1">
            {(
              [
                {
                  mode: "task",
                  title: "Add a task",
                  description: "Say what you’re going to do.",
                  icon: ClipboardList,
                },
                {
                  mode: "proof",
                  title: "Post proof",
                  description: "Show your circle what you finished.",
                  icon: Camera,
                },
                {
                  mode: "check-in",
                  title: "Check in",
                  description: "Share your mood and what’s on your mind.",
                  icon: MessageCircle,
                },
                {
                  mode: "screen-time",
                  title: "Post screen time",
                  description: "Share last week’s daily average.",
                  icon: Smartphone,
                },
                {
                  mode: "sleep",
                  title: "Log sleep",
                  description: "Share how long you slept last night.",
                  icon: Moon,
                },
              ] as const
            ).map((item) => (
              <Button
                key={item.mode}
                variant="ghost"
                className="composer-choice"
                onClick={() => onRequestChange({ mode: item.mode })}
              >
                <item.icon data-icon="inline-start" />
                <span className="flex flex-1 flex-col items-start gap-1">
                  <span>{item.title}</span>
                  <span className="font-normal text-muted-foreground">
                    {item.description}
                  </span>
                </span>
                <ArrowRight data-icon="inline-end" />
              </Button>
            ))}
            <Button
              variant="ghost"
              className="composer-choice"
              onClick={() => {
                onClose();
                if (window.location.pathname === "/streaks")
                  window.dispatchEvent(new Event(newStreakEvent));
                else router.push(newStreakHref);
              }}
            >
              <Flame data-icon="inline-start" />
              <span className="flex flex-1 flex-col items-start gap-1">
                <span>Start a streak</span>
                <span className="font-normal text-muted-foreground">
                  Quit something or build a daily habit.
                </span>
              </span>
              <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
        )}
        {mode === "task" && (
          <FieldGroup>
            <Field data-disabled={pending}>
              <FieldLabel htmlFor="social-task-title">
                What will you do?
              </FieldLabel>
              <Input
                id="social-task-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
                placeholder="Finish the physics problem set"
                required
                disabled={pending}
                autoFocus
              />
            </Field>
            {!task && !repeat && !repeating && (
              <Field>
                <FieldLabel htmlFor="task-due-day">
                  Due date (optional)
                </FieldLabel>
                <DatePicker
                  id="task-due-day"
                  title="Due date"
                  placeholder="No due date"
                  min={day}
                  today={day}
                  value={dueDay}
                  onChange={setDueDay}
                  clearable
                  disabled={pending}
                  className="w-full"
                />
                <FieldDescription>
                  {dueDay
                    ? `Proof is due at the end of this day in ${zone}.`
                    : "Leave blank for the usual 24 hours."}
                </FieldDescription>
              </Field>
            )}
            {!task && (
              <TaskRepeatPicker
                value={weekdays}
                onChange={setWeekdays}
                disabled={pending}
                required={!!repeat}
              />
            )}
            {canStartToday && (
              <Field orientation="horizontal" data-disabled={pending}>
                <Checkbox
                  id="social-task-start-today"
                  checked={startToday}
                  onCheckedChange={setStartToday}
                  disabled={pending}
                />
                <FieldContent>
                  <FieldLabel htmlFor="social-task-start-today">
                    Start today
                  </FieldLabel>
                  <FieldDescription>
                    Adds today’s task now, with proof due by the end of today.
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          </FieldGroup>
        )}
        {mode === "proof" && !task && (
          <div className="flex flex-col gap-2">
            {eligible.map((item) => (
              <Button
                key={item.id}
                variant="outline"
                className="composer-choice"
                onClick={() => onRequestChange({ mode: "proof", task: item })}
              >
                <ClipboardList data-icon="inline-start" />
                <span className="flex-1 whitespace-normal text-left">
                  {item.title}
                </span>
                <ArrowRight data-icon="inline-end" />
              </Button>
            ))}
            {!eligible.length && (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <ClipboardList />
                  </EmptyMedia>
                  <EmptyTitle>No tasks waiting for proof</EmptyTitle>
                </EmptyHeader>
                <Button onClick={() => onRequestChange({ mode: "task" })}>
                  <Plus data-icon="inline-start" /> Add a task
                </Button>
              </Empty>
            )}
          </div>
        )}
        {mode === "proof" && task && step === "media" && (
          <MediaPicker
            files={files}
            onChange={(next) => {
              setFiles(next);
              setUploadedIds(null);
            }}
            disabled={pending}
            required
          />
        )}
        {mode === "proof" && task && step === "details" && (
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="social-caption">
                Add a caption{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </FieldLabel>
              <MentionTextarea
                circleId={circleId}
                id="social-caption"
                value={note}
                onValueChange={setNote}
                maxLength={500}
                disabled={pending}
                placeholder="A little context for your friends…"
              />
            </Field>
            <p className="text-sm text-muted-foreground">
              {files.length} attachment{files.length === 1 ? "" : "s"} ready to
              post.
            </p>
          </FieldGroup>
        )}
        {error && (
          <Alert ref={errorRef} variant="destructive" className="mt-4">
            <AlertTitle>
              {mode === "task" ? "Could not save task" : "Could not post"}
            </AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {pending && (
          <div className="mt-4">
            <UploadStatus status={uploadStatus} percent={uploadPercent} />
          </div>
        )}
      </form>
      {mode !== "choose" && (
        <SheetFooter className="flex-row flex-wrap border-t">
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (mode === "proof" && task) {
                if (step === "details") setStep("media");
                else onRequestChange({ mode: "proof" });
              } else if (mode === "task" && (task || repeat)) {
                onClose();
              } else {
                onRequestChange({
                  mode: "choose",
                });
              }
            }}
          >
            <ArrowLeft data-icon="inline-start" />{" "}
            {mode === "task" && (task || repeat) ? "Cancel" : "Back"}
          </Button>
          {mode === "proof" && task && step === "media" && (
            <Button
              className="flex-1"
              disabled={pending || !files.length}
              onClick={() => setStep("details")}
            >
              Next
              <ArrowRight data-icon="inline-end" />
            </Button>
          )}
          {ready && (
            <Button
              className="flex-1"
              form="social-composer-form"
              type="submit"
              disabled={pending}
            >
              {/* Posting proof shows a progress bar; a spinner would repeat it. */}
              {pending && mode !== "proof" && (
                <Spinner data-icon="inline-start" />
              )}
              {mode === "task"
                ? pending
                  ? "Saving task…"
                  : "Save task"
                : mode === "proof"
                  ? pending
                    ? "Posting proof…"
                    : "Post proof"
                  : pending
                    ? "Posting check-in…"
                    : "Post check-in"}
            </Button>
          )}
          {mode === "task" && !task && !repeat && (
            <Button
              variant="outline"
              className="w-full sm:w-auto"
              form="social-composer-form"
              type="submit"
              value="create-another"
              disabled={pending}
            >
              Save and create another
            </Button>
          )}
        </SheetFooter>
      )}
    </>
  );
}
