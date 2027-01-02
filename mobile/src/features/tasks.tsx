import DateTimePicker from "@expo/ui/community/datetime-picker";
import { router, useIsFocused } from "expo-router";
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Flame,
  ImagePlus,
  MessageCircle,
  Pencil,
  Plus,
  Repeat2,
  Smartphone,
  Smile,
  Trash2,
  UserPlus,
  Video,
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Keyboard,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";
import { searchFeelings } from "../../../lib/feelings";
import { maxMediaCount, mediaHint } from "../../../lib/media-policy";
import type { MobileToday } from "../../../lib/mobile-types";
import { impacts, journalPrompts } from "../../../lib/mood";
import { celebrating } from "../../../lib/new-year";
import type {
  SocialRecurringTask,
  SocialTask,
} from "../../../lib/social-types";
import { canSubmitProof } from "../../../lib/task-policy";
import {
  browserTimeZone,
  dateKey,
  dayStart,
  formatDayShort,
  shiftDateKey,
} from "../../../lib/time";
import { pickMedia } from "../data/attachments";
import { markTaskListInteractive } from "../data/observe";
import { patchOnSave, type SavedTask, saveTask } from "../data/optimistic";
import {
  useAction,
  useApp,
  useResource,
  useVisibleInterval,
} from "../data/state";
import { timelapseSupported } from "../data/timelapses";
import { taskDue, taskState, todayPlan } from "../data/today";
import {
  alpha,
  Badge,
  Button,
  Card,
  c,
  Days,
  Empty,
  Field,
  go,
  Loading,
  layout,
  Notice,
  Row,
  Section,
  Segmented,
  Sheet,
  surface,
  T,
  Tick,
  useAccent,
  useTheme,
} from "../ui/kit";
import { NewYear } from "../ui/new-year";
import { type Shortcut, Shortcuts } from "../ui/shortcuts";
import { Skyline } from "../ui/skyline";
import { MoodComposer, ProofComposer } from "./composers";
import { LogForm } from "./streaks";
import { TimelapseAttach } from "./timelapse";

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function MediaPicker({
  value,
  onChange,
  onBusyChange,
  disabled,
  photosOnly = false,
  multiple = true,
  compact = false,
  recording,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  onBusyChange: (busy: boolean) => void;
  disabled: boolean;
  photosOnly?: boolean;
  multiple?: boolean;
  /** Small inline controls, for comment and verdict boxes. */
  compact?: boolean;
  recording?: SocialTask;
}) {
  const { circle } = useApp();
  const [status, setStatus] = useState(""),
    [error, setError] = useState("");
  if (status)
    return (
      <View
        accessibilityLiveRegion="polite"
        style={[layout.row, { minHeight: compact ? 36 : 48 }]}
      >
        <ImagePlus size={17} color={c.muted} />
        <T color={c.muted} style={layout.flex}>
          {status}
        </T>
      </View>
    );
  const attached = value.length > 0;
  const pick = (
    <Button
      kind={compact ? "secondary" : "outline"}
      compact={compact}
      full={!compact}
      icon={attached ? CheckCheck : ImagePlus}
      label={
        attached
          ? `${value.length} attached · Replace`
          : photosOnly
            ? "Choose screenshot"
            : compact
              ? "Photos or video"
              : "Library"
      }
      disabled={disabled}
      onPress={async () => {
        if (!circle || disabled) return;
        onBusyChange(true);
        setError("");
        setStatus("Opening picker…");
        try {
          const ids = await pickMedia(
            circle.id,
            photosOnly,
            multiple,
            setStatus,
          );
          if (ids.length) onChange(ids);
        } catch (e) {
          const message = e instanceof Error ? e.message : "Upload failed.";
          setError(
            attached
              ? `${message} Your previous selection is still attached.`
              : message,
          );
        } finally {
          setStatus("");
          onBusyChange(false);
        }
      }}
    />
  );
  const timelapse = !photosOnly && timelapseSupported && (
    <TimelapseAttach
      compact={compact || attached}
      recording={recording}
      disabled={disabled || (multiple && value.length >= maxMediaCount)}
      onAttach={(id) => {
        setError("");
        onChange(multiple ? [...value, id] : [id]);
      }}
    />
  );
  return (
    <View style={{ gap: 8 }}>
      {attached ? (
        <>
          {pick}
          <View style={[layout.wrap, { justifyContent: "space-between" }]}>
            {timelapse}
            <Button
              kind="plain"
              compact
              icon={Trash2}
              label={value.length > 1 ? "Remove all" : "Remove"}
              disabled={disabled}
              onPress={() => {
                setError("");
                onChange([]);
              }}
            />
          </View>
        </>
      ) : compact ? (
        <View style={layout.wrap}>
          {pick}
          {timelapse}
        </View>
      ) : (
        <View style={layout.wrap}>
          <View style={{ flexGrow: 1, flexBasis: 136 }}>{pick}</View>
          {timelapse && (
            <View style={{ flexGrow: 1, flexBasis: 136 }}>{timelapse}</View>
          )}
        </View>
      )}
      {!compact && multiple && !photosOnly && (
        <T color={c.muted} size={13}>
          {mediaHint}
        </T>
      )}
      <Notice message={error} />
    </View>
  );
}
/** Calendar days always belong to the circle, even while travelling. */
function DuePicker({
  value,
  onChange,
  timeZone = browserTimeZone(),
}: {
  value: string;
  onChange: (day: string) => void;
  timeZone?: string;
}) {
  const accent = useAccent();
  const today = dateKey(timeZone);
  const tomorrow = shiftDateKey(today, 1);
  const [calendar, setCalendar] = useState(false);
  const specific = !!value && value !== today && value !== tomorrow;
  return (
    <View style={{ gap: 10 }}>
      <T size={14} weight="500" color={c.muted}>
        Proof due
      </T>
      <Segmented
        options={[
          { value: "", label: "24 hours" },
          { value: today, label: "Today" },
          { value: tomorrow, label: "Tomorrow" },
          { value: "date", label: "Date" },
        ]}
        value={calendar || specific ? "date" : value}
        onChange={(choice) => {
          setCalendar(choice === "date");
          if (choice === "date") {
            Keyboard.dismiss();
            if (!value) onChange(tomorrow);
          } else onChange(choice);
        }}
      />
      {(calendar || specific) &&
        (Platform.OS === "ios" ? (
          <DateTimePicker
            themeVariant="dark"
            display="inline"
            mode="date"
            accentColor={accent}
            timeZoneName={timeZone}
            minimumDate={dayStart(today, timeZone)}
            value={dayStart(value || tomorrow, timeZone)}
            onValueChange={(_, date) => onChange(dateKey(timeZone, date))}
          />
        ) : (
          <input
            type="date"
            aria-label="Proof due date"
            min={today}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            style={{
              colorScheme: "dark",
              color: c.text,
              backgroundColor: c.bg,
              border: `1px solid ${c.input}`,
              borderRadius: 12,
              padding: 12,
              fontSize: 16,
            }}
          />
        ))}
      <T size={13} color={c.muted}>
        {value
          ? `End of ${formatDayShort(value)} · ${timeZone.replaceAll("_", " ")}`
          : "You’ll have 24 hours from when you add the task."}
      </T>
    </View>
  );
}
function TaskForm({
  task,
  repeat,
  close,
}: {
  task?: SocialTask;
  repeat?: SocialRecurringTask;
  close: () => void;
}) {
  const { circle, cache } = useApp();
  const a = useAction();
  const [titleDraft, setTitle] = useState<string>(),
    [repeating, setRepeating] = useState(!!repeat),
    [daysDraft, setDays] = useState<number[]>();
  const days = daysDraft ?? repeat?.weekdays ?? [1, 2, 3, 4, 5];
  const title = titleDraft ?? task?.title ?? repeat?.title ?? "";
  const [dueDay, setDueDay] = useState("");
  const [remove, setRemove] = useState(false);
  const path = repeat
    ? `/api/commitments/recurring/${repeat.id}`
    : task
      ? `/api/commitments/${task.id}`
      : repeating
        ? "/api/commitments/recurring"
        : "/api/commitments";
  return (
    <Sheet
      title={task ? "Edit task" : repeat ? "Repeating task" : "Add a task"}
      close={close}
      dismissible={!a.busy}
    >
      <Field
        label="Task"
        autoFocus
        returnKeyType="done"
        placeholder="What will you finish?"
        maxLength={100}
        value={title}
        onChangeText={setTitle}
      />
      {!task && !repeat && (
        <Segmented
          value={repeating ? "repeat" : "once"}
          onChange={(value) => setRepeating(value === "repeat")}
          options={[
            { value: "once", label: "One time" },
            { value: "repeat", label: "Repeating", icon: Repeat2 },
          ]}
        />
      )}
      {!task && !repeat && !repeating && (
        <DuePicker
          value={dueDay}
          onChange={setDueDay}
          timeZone={circle?.timeZone}
        />
      )}
      {repeating && (
        <View style={{ gap: 8 }}>
          <T size={14} weight="500" color={c.muted}>
            Repeat on
          </T>
          <Days value={days} onChange={setDays} />
          {!days.length && <T color={c.danger}>Choose at least one day.</T>}
        </View>
      )}
      <Notice message={a.error} />
      <View style={{ gap: 10 }}>
        <Button
          full
          kind="primary"
          label={
            a.busy ? "Saving…" : task || repeat ? "Save changes" : "Add task"
          }
          disabled={!title.trim() || a.busy || (repeating && !days.length)}
          onPress={() =>
            a.run(async () => {
              const commit = patchOnSave<MobileToday>(
                cache,
                "/api/mobile/today",
              );
              const result = await a.mutate<{ task?: SavedTask }>(
                path,
                task || repeat ? "PATCH" : "POST",
                {
                  title,
                  circleId: circle?.id,
                  ...(repeating ? { weekdays: days } : {}),
                  ...(!task && !repeating && dueDay ? { dueDay } : {}),
                },
              );
              const saved = result.task;
              if (!repeating && saved)
                commit((today) => saveTask(today, saved, !task));
              close();
            })
          }
        />
        {repeat && (
          <Button
            full
            label={repeat.paused ? "Resume" : "Pause"}
            disabled={a.busy}
            onPress={() =>
              a.run(async () => {
                await a.mutate(path, "PATCH", { paused: !repeat.paused });
                close();
              })
            }
          />
        )}
        {(repeat || task) && (
          <Button
            full
            kind={remove ? "danger" : "plain"}
            label={remove ? "Tap again to delete" : "Delete"}
            disabled={a.busy}
            onPress={() => {
              if (!remove) {
                setRemove(true);
                return;
              }
              void a.run(async () => {
                await a.mutate(
                  repeat ? path : `/api/content/task/${task?.id}`,
                  "DELETE",
                  { circleId: circle?.id },
                );
                close();
              });
            }}
          />
        )}
      </View>
    </Sheet>
  );
}
function acceptsProof(task: SocialTask) {
  return (
    canSubmitProof({
      ...task,
      dueAt: new Date(task.dueAt),
      proofSubmittedAt: task.proofSubmittedAt
        ? new Date(task.proofSubmittedAt)
        : null,
    }) &&
    (!task.proof || task.proof.reviewStatus === "CHALLENGED")
  );
}

export function ProofPicker({ close }: { close: () => void }) {
  const { data, error } = useResource<MobileToday>("/api/mobile/today");
  const [taskId, select] = useState<string>();
  const [create, setCreate] = useState(false);
  const task = data?.tasks.find((item) => item.id === taskId);
  if (create) return <TaskForm close={close} />;
  if (task)
    return (
      <TaskDetail
        task={task}
        solo={data?.solo}
        close={close}
        back={() => select(undefined)}
      />
    );
  const eligible = data?.tasks.filter(acceptsProof);
  return (
    <Sheet title="Show the work" close={close}>
      {!eligible ? (
        <Loading error={error} />
      ) : eligible.length ? (
        <>
          <T color={c.muted} size={15}>
            Pick the task you finished.
          </T>
          <Card list>
            {eligible.map((item) => (
              <TaskRow
                key={item.id}
                task={item}
                onPress={() => select(item.id)}
              />
            ))}
          </Card>
        </>
      ) : (
        <>
          <Empty icon={ClipboardList} title="No tasks waiting for proof" />
          <Button
            label="Add a task"
            kind="primary"
            icon={Plus}
            onPress={() => setCreate(true)}
          />
        </>
      )}
    </Sheet>
  );
}

export function TaskDetail({
  task,
  back,
  close,
  showDiscussionLink = true,
  solo = false,
}: {
  task: SocialTask;
  close: () => void;
  back?: () => void;
  showDiscussionLink?: boolean;
  // Solo circles have no reviewers, so tasks can be marked done directly.
  solo?: boolean;
}) {
  const a = useAction();
  const [note, setNote] = useState(""),
    [ids, setIds] = useState<string[]>([]),
    [uploading, setUploading] = useState(false),
    [edit, setEdit] = useState(false);
  const { circle } = useApp();
  const [cancel, setCancel] = useState(false);
  const active = !["VERIFIED", "MISSED", "CANCELLED"].includes(task.status);
  const canEdit =
    active &&
    !task.proof &&
    !task.proofSubmittedAt &&
    new Date(task.dueAt).getTime() > Date.now();
  const canPost = acceptsProof(task);
  const state = taskState(task);
  if (edit) return <TaskForm task={task} close={close} />;
  const taskOptions = (
    <>
      {task.proof && (
        <Card list>
          <Row
            title={
              task.proof.reviewStatus === "CHALLENGED"
                ? "Your proof was challenged"
                : "Proof and reviews"
            }
            detail="See what your circle said."
            icon={MessageCircle}
            onPress={() => {
              close();
              go(`/posts/proof/${task.proof?.id}`);
            }}
          />
        </Card>
      )}
      {canPost && solo && !task.proof && !task.proofSubmittedAt && (
        <View style={{ gap: 8 }}>
          <Button
            full
            kind="primary"
            label="Mark done"
            disabled={a.busy || uploading}
            onPress={() =>
              a.run(async () => {
                await a.mutate(`/api/commitments/${task.id}/complete`, "POST");
                close();
              })
            }
          />
          <T size={13} color={c.muted} style={{ textAlign: "center" }}>
            You're the only one in this circle, so a photo is optional.
          </T>
        </View>
      )}
    </>
  );
  const actions = (
    <>
      {(showDiscussionLink || canEdit || active) && (
        <Card list>
          {showDiscussionLink && (
            <Row
              title="Discuss this task"
              icon={MessageCircle}
              color={c.muted}
              onPress={() => {
                close();
                go(`/tasks/${task.id}`);
              }}
            />
          )}
          {canEdit && (
            <Row
              title="Edit task"
              icon={Pencil}
              color={c.muted}
              onPress={a.busy || uploading ? undefined : () => setEdit(true)}
            />
          )}
          {active && !canEdit && (
            <Row
              danger
              title={cancel ? "Tap again to cancel this task" : "Cancel task"}
              detail={
                cancel
                  ? "This removes the proof and its discussion. The task stays in your history."
                  : undefined
              }
              icon={Trash2}
              chevron={false}
              onPress={() => {
                if (a.busy || uploading) return;
                if (!cancel) {
                  setCancel(true);
                  return;
                }
                void a.run(async () => {
                  await a.mutate(`/api/content/task/${task.id}`, "DELETE", {
                    circleId: circle?.id,
                  });
                  close();
                });
              }}
            />
          )}
        </Card>
      )}
    </>
  );
  if (ProofComposer && canPost)
    return (
      <ProofComposer
        key={task.id}
        task={task}
        close={close}
        back={back}
        action={a}
      >
        <T color={c.muted}>Proof due {taskDue(task, circle?.timeZone)}</T>
        {taskOptions}
        {actions}
      </ProofComposer>
    );
  return (
    <Sheet title={task.title} close={close} dismissible={!a.busy && !uploading}>
      <View style={layout.wrap}>
        <Badge label={state.label} tone={state.tone} />
        <T size={14} color={c.muted} style={{ flexShrink: 1 }}>
          Proof due {taskDue(task, circle?.timeZone)}
        </T>
      </View>
      {taskOptions}
      {canPost && (
        <Card prominent title={task.proof ? "Try again" : "Post your proof"}>
          <MediaPicker
            value={ids}
            onChange={setIds}
            onBusyChange={setUploading}
            disabled={a.busy}
            recording={task}
          />
          <Field
            label="Note (optional)"
            multiline
            maxLength={500}
            placeholder="Anything your circle should know?"
            value={note}
            onChangeText={setNote}
            style={{ minHeight: 72 }}
          />
          <Button
            full
            kind="primary"
            label={
              a.busy
                ? "Posting…"
                : task.proof
                  ? "Replace proof"
                  : "Submit proof"
            }
            disabled={!ids.length || a.busy || uploading}
            onPress={() =>
              a.run(async () => {
                await a.mutate(`/api/commitments/${task.id}/proof`, "POST", {
                  mediaIds: ids,
                  note,
                });
                close();
              })
            }
          />
        </Card>
      )}
      <Notice message={a.error} />
      {actions}
    </Sheet>
  );
}
const moods = [
  [-100, "Very low"],
  [-66, "Low"],
  [-33, "A little low"],
  [0, "Neutral"],
  [33, "Pretty good"],
  [66, "Good"],
  [100, "Great"],
] as const;
/** Seven steps from very low to great, colored along the way. */
function MoodScale({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const label = moods.find(([level]) => level === value)?.[1] ?? "Neutral";
  const tone = (level: number) =>
    level < 0 ? c.danger : level > 0 ? c.mint : c.muted;
  return (
    <View style={{ gap: 12 }}>
      <View style={[layout.row, { justifyContent: "space-between" }]}>
        <T size={13} weight="500" color={c.muted}>
          Your mood
        </T>
        <T size={17} weight="600" color={tone(value)}>
          {label}
        </T>
      </View>
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: "row", gap: 6 }}
      >
        {moods.map(([level, name]) => {
          const on = level === value;
          const color = tone(level);
          const strength = 0.12 + (Math.abs(level) / 100) * 0.25;
          return (
            <Pressable
              key={level}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ checked: on }}
              onPress={() => onChange(level)}
              style={({ pressed }) => ({
                flex: 1,
                height: 44,
                borderRadius: 12,
                backgroundColor: on
                  ? color
                  : alpha(color === c.muted ? "#a1a1aa" : color, strength),
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.7 : 1,
                transform: [{ scale: on ? 1.06 : 1 }],
              })}
            >
              {on && <Check size={19} strokeWidth={3} color={c.onAccent} />}
            </Pressable>
          );
        })}
      </View>
      <View style={[layout.row, { justifyContent: "space-between" }]}>
        <T size={12} color={c.quiet}>
          Very low
        </T>
        <T size={12} color={c.quiet}>
          Great
        </T>
      </View>
    </View>
  );
}
export function MoodForm({ close }: { close: () => void }) {
  const { circle, boot } = useApp();
  if (MoodComposer)
    return (
      <MoodComposer
        key={JSON.stringify([boot?.viewer?.id, circle?.id])}
        close={close}
      />
    );
  return <BasicMoodForm close={close} />;
}
function BasicMoodForm({ close }: { close: () => void }) {
  const a = useAction();
  const [uploading, setUploading] = useState(false);
  const [level, setLevel] = useState(0),
    [journal, setJournal] = useState(""),
    [ids, setIds] = useState<string[]>([]);
  const [selectedFeelings, setFeelings] = useState<string[]>([]);
  const [selectedImpacts, setImpacts] = useState<string[]>([]);
  const [details, setDetails] = useState(false);
  const [search, setSearch] = useState("");
  return (
    <Sheet
      title="How are you feeling?"
      close={close}
      dismissible={!a.busy && !uploading}
    >
      <MoodScale value={level} onChange={setLevel} />
      <Button
        kind="secondary"
        icon={details ? ChevronUp : ChevronDown}
        full
        label={
          details
            ? "Hide feelings and influences"
            : "Add feelings and influences"
        }
        onPress={() => setDetails(!details)}
      />
      {details && (
        <>
          <Field
            label="Find a feeling"
            value={search}
            onChangeText={setSearch}
          />
          <View style={layout.wrap}>
            {searchFeelings(search)
              .slice(0, 24)
              .map(({ word }) => (
                <Button
                  key={word}
                  compact
                  kind="outline"
                  label={word}
                  selected={selectedFeelings.includes(word)}
                  onPress={() =>
                    setFeelings((values) =>
                      values.includes(word)
                        ? values.filter((value) => value !== word)
                        : [...values, word],
                    )
                  }
                />
              ))}
          </View>
          {selectedFeelings.length > 0 && (
            <T color={c.muted}>{selectedFeelings.join(", ")}</T>
          )}
          <T weight="600">What's affecting you?</T>
          <View style={layout.wrap}>
            {impacts.map(({ id, label }) => (
              <Button
                key={id}
                compact
                kind="outline"
                label={label}
                selected={selectedImpacts.includes(id)}
                onPress={() =>
                  setImpacts((values) =>
                    values.includes(id)
                      ? values.filter((value) => value !== id)
                      : [...values, id],
                  )
                }
              />
            ))}
          </View>
          <T color={c.muted}>
            {
              journalPrompts({
                valence: level,
                feelings: selectedFeelings,
                impacts: selectedImpacts,
              })[0]
            }
          </T>
        </>
      )}
      <Field
        label="Journal"
        placeholder="What's on your mind?"
        multiline
        maxLength={5000}
        value={journal}
        onChangeText={setJournal}
      />
      <MediaPicker
        value={ids}
        onChange={setIds}
        onBusyChange={setUploading}
        disabled={a.busy}
      />
      <Notice message={a.error} />
      <Button
        full
        kind="primary"
        label="Share check-in"
        disabled={a.busy || uploading}
        onPress={() =>
          a.run(async () => {
            await a.mutate("/api/mood", "POST", {
              valence: level,
              feelings: selectedFeelings,
              impacts: selectedImpacts,
              journal,
              mediaIds: ids,
            });
            close();
          })
        }
      />
    </Sheet>
  );
}
export function TaskRow({
  task,
  onPress,
}: {
  task: SocialTask;
  onPress: () => void;
}) {
  const accent = useAccent();
  const { circle } = useApp();
  const state = taskState(task);
  const done = task.status === "VERIFIED";
  const meta =
    state.tick === "open"
      ? `Due ${taskDue(task, circle?.timeZone)}`
      : done
        ? ""
        : state.label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${state.label}`}
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        {
          gap: 12,
          paddingVertical: 13,
          minHeight: 55,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <View style={{ marginTop: 1 }}>
        <Tick state={state.tick} />
      </View>
      <View style={[layout.flex, { gap: 2 }]}>
        <T
          size={16}
          weight="500"
          color={done ? c.muted : c.text}
          style={
            done
              ? {
                  textDecorationLine: "line-through",
                  textDecorationColor: c.quiet,
                }
              : undefined
          }
        >
          {task.title}
        </T>
        {!!meta && (
          <T
            size={13}
            color={
              task.status === "AWAITING_REVIEW"
                ? accent
                : state.tone === "danger"
                  ? c.danger
                  : c.muted
            }
          >
            {meta}
          </T>
        )}
      </View>
      {task.repeat && <Repeat2 size={16} color={c.quiet} />}
      <ChevronRight size={16} color={c.quiet} />
    </Pressable>
  );
}
function DaySummary({
  day,
  plan,
}: {
  day: string;
  plan: ReturnType<typeof todayPlan>;
}) {
  const { verified, total, open, pending } = plan;
  const missed = total - verified - open - pending;
  const remaining = [
    open && `${open} open`,
    pending && `${pending} in review`,
    missed && `${missed} missed`,
  ]
    .filter(Boolean)
    .join(" · ");
  const accent = useAccent();
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return (
    <View
      style={[
        surface,
        { padding: 20, minHeight: 157, justifyContent: "center" },
      ]}
    >
      <Skyline />
      <View style={{ alignItems: "flex-start", gap: 8, maxWidth: "68%" }}>
        <T size={14} color="#f6dfe9" weight="500">
          {date}
        </T>
        {total ? (
          <>
            <View
              style={[
                layout.row,
                { alignItems: "baseline", gap: 7, flexWrap: "wrap" },
              ]}
            >
              <T size={34} weight="700" style={{ letterSpacing: -1.2 }}>
                {verified}/{total}
              </T>
              <T size={16} weight="500">
                verified
              </T>
            </View>
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Verified tasks"
              accessibilityValue={{ min: 0, max: total, now: verified }}
              style={{
                width: "90%",
                maxWidth: 260,
                height: 6,
                borderRadius: 3,
                backgroundColor: "#ffffff33",
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  width: `${(verified / total) * 100}%`,
                  backgroundColor: verified === total ? c.mint : accent,
                  borderRadius: 3,
                  height: 6,
                }}
              />
            </View>
            <T size={13} color="#f4e2ef">
              {remaining || "All tasks verified"}
            </T>
          </>
        ) : (
          <T size={26} weight="700">
            Your day is open
          </T>
        )}
      </View>
    </View>
  );
}

export function Today({ initialTask }: { initialTask?: string }) {
  const { circle } = useApp();
  const { data, error } = useResource<MobileToday>("/api/mobile/today");
  const [form, setForm] = useState<"new" | "mood" | "recurring" | null>(null);
  const [taskId, setTask] = useState(initialTask);
  const [showEarlier, setShowEarlier] = useState(false);
  const [repeatId, setRepeat] = useState<string>();
  const [logId, setLog] = useState<string>();
  const repeat = data?.recurring.find((item) => item.id === repeatId);
  const log = data?.streaks.find((item) => item.id === logId);
  useEffect(() => setTask(initialTask), [initialTask]);
  const { width } = useWindowDimensions();
  const wide = width >= 850;
  const focused = useIsFocused();
  const ready = focused && Boolean(data && circle);
  useEffect(() => {
    if (ready) markTaskListInteractive();
  }, [ready]);
  if (!data || !circle) return <Loading error={error} />;
  const task = data.tasks.find((t) => t.id === taskId);
  const plan = todayPlan(data.tasks, data.day);
  const actions: Shortcut[] = [
    {
      label: "New task",
      icon: Plus,
      primary: true,
      onPress: () => setForm("new"),
    },
    {
      label: "Check in",
      icon: Smile,
      color: c.amber,
      onPress: () => setForm("mood"),
    },
  ];
  if (timelapseSupported)
    actions.push({
      label: "Timelapse",
      icon: Video,
      onPress: () => router.navigate("/timelapse/record" as never),
    });
  const recap = <DaySummary day={data.day} plan={plan} />;
  const entry = <Shortcuts items={actions} />;
  return (
    <>
      <Notice message={error} />
      <PendingProofs />
      {celebrating(data.day) && <NewYear day={data.day} />}
      <View
        style={{ flexDirection: wide ? "row" : "column", gap: wide ? 22 : 20 }}
      >
        <View style={{ flex: wide ? 1 : undefined, gap: 16, minWidth: 0 }}>
          {recap}
          {!wide && entry}
          <Section
            title="Tasks"
            action={
              data.recurring.length ? (
                <Button
                  icon={Repeat2}
                  label="Repeating"
                  kind="plain"
                  compact
                  onPress={() => setForm("recurring")}
                />
              ) : undefined
            }
          >
            {plan.ordered.length ? (
              <Card list>
                {plan.ordered.map((item) => (
                  <TaskRow
                    key={item.id}
                    task={item}
                    onPress={() => setTask(item.id)}
                  />
                ))}
              </Card>
            ) : (
              <View style={surface}>
                <Empty
                  icon={ClipboardList}
                  title="No tasks yet"
                  detail={
                    data.solo
                      ? "Add a task and mark it done when you finish."
                      : "Create a task, then post proof for your circle."
                  }
                />
              </View>
            )}
          </Section>
          {plan.unresolved.length > 0 && (
            <Card list>
              <Row
                title={`Unresolved · ${plan.unresolved.length}`}
                detail="Earlier tasks waiting for a review or new proof."
                onPress={() => setShowEarlier(!showEarlier)}
                chevron={false}
                right={
                  showEarlier ? (
                    <ChevronUp color={c.muted} size={18} />
                  ) : (
                    <ChevronDown color={c.muted} size={18} />
                  )
                }
              />
              {showEarlier &&
                plan.unresolved.map((item) => (
                  <TaskRow
                    key={item.id}
                    task={item}
                    onPress={() => setTask(item.id)}
                  />
                ))}
            </Card>
          )}
        </View>
        <View style={{ width: wide ? 350 : undefined, gap: 20, minWidth: 0 }}>
          {wide && entry}
          {!!data.streaks.length && (
            <Section
              title="Streaks"
              action={
                <Button
                  compact
                  kind="plain"
                  label="See all"
                  onPress={() => go("/streaks")}
                />
              }
            >
              <Card list>
                {data.streaks.map((streak) => (
                  <Row
                    key={streak.id}
                    icon={Flame}
                    color={c.amber}
                    title={streak.title}
                    detail={`${streak.summary.current} ${streak.summary.current === 1 ? "day" : "days"} in a row`}
                    onPress={() => go(`/streaks/${streak.id}`)}
                    chevron={false}
                    right={
                      <Button
                        compact
                        selected
                        label={streak.kind === "QUIT" ? "Slip" : "Log"}
                        onPress={() => setLog(streak.id)}
                      />
                    }
                  />
                ))}
              </Card>
            </Section>
          )}
          {(data.solo || data.verdicts > 0 || data.screenTimeDue) && (
            <Section title="Your circle">
              <Card list>
                {data.solo && (
                  <Row
                    icon={UserPlus}
                    title={
                      circle.role === "OWNER" ? "Invite friends" : "Solo circle"
                    }
                    detail="You can mark tasks done without proof while you're here on your own."
                    onPress={
                      circle.role === "OWNER" ? () => go("/admin") : undefined
                    }
                  />
                )}
                {!data.solo && data.verdicts > 0 && (
                  <Row
                    icon={CheckCheck}
                    color={c.mint}
                    title={`Review ${data.verdicts} ${data.verdicts === 1 ? "post" : "posts"}`}
                    onPress={() => go("/squad?view=review")}
                  />
                )}
                {data.screenTimeDue && (
                  <Row
                    icon={Smartphone}
                    title="Post last week's screen time"
                    onPress={() => go("/screen-time?post=1")}
                  />
                )}
              </Card>
            </Section>
          )}
        </View>
      </View>
      {form === "recurring" && (
        <Sheet title="Repeating tasks" close={() => setForm(null)}>
          <Card list>
            {data.recurring.map((item) => (
              <Row
                key={item.id}
                icon={Repeat2}
                title={item.title}
                detail={
                  item.paused
                    ? "Paused"
                    : item.weekdays.map((d) => dayNames[d]).join(", ")
                }
                onPress={() => {
                  setForm(null);
                  setRepeat(item.id);
                }}
              />
            ))}
          </Card>
        </Sheet>
      )}
      {form === "new" && <TaskForm close={() => setForm(null)} />}
      {form === "mood" && <MoodForm close={() => setForm(null)} />}
      {task && (
        <TaskDetail
          task={task}
          solo={data.solo}
          close={() => {
            setTask(undefined);
            if (initialTask) router.setParams({ focus: undefined });
          }}
        />
      )}
      {repeat && (
        <TaskForm repeat={repeat} close={() => setRepeat(undefined)} />
      )}
      {log && <LogForm streak={log} close={() => setLog(undefined)} />}
    </>
  );
}
// Photos usually finish in a moment. Only work that takes longer than this
// earns a status card; anything quicker just appears in the feed.
const quietMs = 1500;

function PendingProofs() {
  const { cache, live } = useApp();
  const { data } = useResource<{
    pending: {
      id: string;
      proofId: string | null;
      error: string | null;
      progress: number;
    }[];
  }>("/api/media/pending");
  const action = useAction();
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const processing = data?.pending.some((item) => !item.proofId && !item.error);
  // Media events normally advance progress. Poll only as a visible fallback.
  useVisibleInterval(
    () => cache.invalidatePath("/api/media/pending"),
    processing ? (live ? 15_000 : 4_000) : null,
  );
  useEffect(() => {
    for (const item of data?.pending ?? [])
      if (!item.proofId && !item.error && !timers.current.has(item.id))
        timers.current.set(
          item.id,
          setTimeout(
            () => setShown((current) => new Set(current).add(item.id)),
            quietMs,
          ),
        );
  }, [data]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);
  return (
    <>
      {data?.pending
        .filter((item) => !item.proofId && (item.error || shown.has(item.id)))
        .map((item) =>
          item.error ? (
            <Card key={item.id}>
              <T color={c.danger}>{item.error}</T>
              <View style={layout.wrap}>
                {["retry", "dismiss"].map((kind) => (
                  <Button
                    key={kind}
                    compact
                    kind={kind === "retry" ? "primary" : "secondary"}
                    label={kind === "retry" ? "Retry processing" : "Dismiss"}
                    disabled={action.busy}
                    onPress={() =>
                      action.run(async () => {
                        await action.mutate("/api/media/pending", "POST", {
                          id: item.id,
                          action: kind,
                        });
                      })
                    }
                  />
                ))}
              </View>
            </Card>
          ) : (
            <Card key={item.id}>
              <View style={[layout.row, { gap: 12 }]}>
                <T style={layout.flex} weight="600">
                  Posting your proof
                </T>
                {item.progress > 0 && (
                  <T
                    size={13}
                    color={c.muted}
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {item.progress}%
                  </T>
                )}
              </View>
              <ProofProgress value={item.progress} />
              <T size={13} color={c.muted}>
                Your upload is done and we're finishing up on our end. Feel free
                to leave or close the app; your post will show up in the feed
                when it's ready.
              </T>
            </Card>
          ),
        )}
      <Notice message={action.error} />
    </>
  );
}

/** Real progress for videos; a gliding segment while the amount is unknown. */
function ProofProgress({ value }: { value: number }) {
  const accent = useAccent();
  const { reduceMotion } = useTheme();
  const [width, setWidth] = useState(0);
  const sweep = useRef(new Animated.Value(0)).current;
  const unknown = !(value > 0);
  useEffect(() => {
    if (!unknown || reduceMotion || !width) return;
    const loop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: 1600,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      sweep.setValue(0);
    };
  }, [unknown, reduceMotion, width, sweep]);
  const segment = width / 3;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Posting your proof"
      accessibilityValue={
        unknown ? undefined : { min: 0, max: 100, now: value }
      }
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{
        height: 4,
        borderRadius: 2,
        backgroundColor: "rgba(255,255,255,0.08)",
        overflow: "hidden",
      }}
    >
      {unknown ? (
        <Animated.View
          style={{
            width: reduceMotion ? "100%" : segment,
            height: 4,
            borderRadius: 2,
            backgroundColor: accent,
            opacity: reduceMotion ? 0.4 : 1,
            transform: [
              {
                translateX: sweep.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-segment, width],
                }),
              },
            ],
          }}
        />
      ) : (
        <View
          style={{
            width: `${Math.min(100, value)}%`,
            height: 4,
            borderRadius: 2,
            backgroundColor: accent,
          }}
        />
      )}
    </View>
  );
}
