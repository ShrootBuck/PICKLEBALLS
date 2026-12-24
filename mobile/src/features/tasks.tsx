import { router, useIsFocused } from "expo-router";
import {
  CheckCheck,
  ChevronRight,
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
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { searchFeelings } from "../../../lib/feelings";
import type { MobileToday } from "../../../lib/mobile-types";
import { impacts, journalPrompts } from "../../../lib/mood";
import type {
  SocialRecurringTask,
  SocialTask,
} from "../../../lib/social-types";
import type { StreakView } from "../../../lib/streak-policy";
import { canSubmitProof } from "../../../lib/task-policy";
import { pickMedia } from "../data/attachments";
import { markTaskListInteractive } from "../data/observe";
import { invalidatePath, useAction, useApp, useResource } from "../data/state";
import { timelapseSupported } from "../data/timelapses";
import { todayPlan } from "../data/today";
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
import { type Shortcut, Shortcuts } from "../ui/shortcuts";
import { Skyline } from "../ui/skyline";
import { LogForm } from "./streaks";
import { TimelapseAttach } from "./timelapse";

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const tones = {
  OPEN: "outline",
  AWAITING_REVIEW: "accent",
  VERIFIED: "success",
  MISSED: "danger",
  RENEGOTIATED: "outline",
  CANCELLED: "neutral",
} as const;
const due = (task: SocialTask) =>
  new Date(task.dueAt).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const statuses: Record<SocialTask["status"], string> = {
  OPEN: "Open",
  AWAITING_REVIEW: "In review",
  VERIFIED: "Verified",
  MISSED: "Missed",
  RENEGOTIATED: "Revised",
  CANCELLED: "Cancelled",
};
export function MediaPicker({
  value,
  onChange,
  photosOnly = false,
  multiple = true,
  compact = false,
  recording,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  photosOnly?: boolean;
  multiple?: boolean;
  /** Small inline controls, for comment and verdict boxes. */
  compact?: boolean;
  recording?: { task: SocialTask; closeEmptyDraft?: () => void };
}) {
  const { circle } = useApp();
  const [status, setStatus] = useState(""),
    [error, setError] = useState("");
  const pick = (
    <Button
      kind={compact ? "secondary" : "outline"}
      compact={compact}
      full={!compact}
      icon={ImagePlus}
      label={
        status ||
        (value.length
          ? `${value.length} attached · Change`
          : photosOnly
            ? "Choose screenshot"
            : compact
              ? "Photos or video"
              : "Library")
      }
      disabled={!!status}
      onPress={async () => {
        if (!circle) return;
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
          setError(e instanceof Error ? e.message : "Upload failed.");
        } finally {
          setStatus("");
        }
      }}
    />
  );
  const timelapse = !photosOnly && timelapseSupported && (
    <TimelapseAttach
      compact={compact}
      recording={recording}
      disabled={!!status}
      onAttach={(id) => onChange(multiple ? [...value, id].slice(-6) : [id])}
    />
  );
  return (
    <View style={{ gap: 8 }}>
      {compact ? (
        <View style={[layout.wrap, { gap: 6 }]}>
          {pick}
          {timelapse}
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>{pick}</View>
          {timelapse && <View style={{ flex: 1 }}>{timelapse}</View>}
        </View>
      )}
      {value.length > 0 && (
        <Button
          kind="plain"
          compact
          label={compact ? "Remove" : "Remove attachments"}
          onPress={() => onChange([])}
        />
      )}
      <Notice message={error} />
    </View>
  );
}
/** The next two weeks as chips, in the circle's time zone. */
function DuePicker({
  value,
  onChange,
  timeZone,
}: {
  value: string;
  onChange: (day: string) => void;
  timeZone?: string;
}) {
  const accent = useAccent();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const days = Array.from({ length: 14 }, (_, offset) => {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    const day = date.toISOString().slice(0, 10);
    return {
      day,
      label:
        offset === 0
          ? "Today"
          : offset === 1
            ? "Tomorrow"
            : date.toLocaleDateString("en-US", {
                weekday: "short",
                day: "numeric",
                timeZone: "UTC",
              }),
    };
  });
  const options = [{ day: "", label: "In 24 hours" }, ...days];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -20 }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
    >
      {options.map((option) => {
        const on = option.day === value;
        return (
          <Pressable
            key={option.day || "default"}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(option.day)}
            style={({ pressed }) => ({
              minHeight: 38,
              paddingHorizontal: 14,
              borderRadius: 999,
              justifyContent: "center",
              backgroundColor: on ? accent : "rgba(255,255,255,0.08)",
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <T size={14} weight="600" color={on ? c.onAccent : c.text}>
              {option.label}
            </T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
export function TaskForm({
  task,
  repeat,
  close,
}: {
  task?: SocialTask;
  repeat?: SocialRecurringTask;
  close: () => void;
}) {
  const { circle } = useApp();
  const a = useAction();
  const [title, setTitle] = useState(task?.title ?? repeat?.title ?? ""),
    [repeating, setRepeating] = useState(!!repeat),
    [days, setDays] = useState(repeat?.weekdays ?? [1, 2, 3, 4, 5]);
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
        <View style={{ gap: 8 }}>
          <T size={13} weight="500" color={c.muted}>
            Proof due
          </T>
          <DuePicker
            value={dueDay}
            onChange={setDueDay}
            timeZone={circle?.timeZone}
          />
          <T size={13} color={c.muted}>
            {dueDay
              ? `Proof is due at the end of that day in ${circle?.timeZone ?? "your circle’s timezone"}.`
              : "Proof is due 24 hours from now."}
          </T>
        </View>
      )}
      {repeating && <Days value={days} onChange={setDays} />}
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
              await a.mutate(path, task || repeat ? "PATCH" : "POST", {
                title,
                circleId: circle?.id,
                ...(repeating ? { weekdays: days } : {}),
                ...(!task && !repeating && dueDay ? { dueDay } : {}),
              });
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
export function TaskDetail({
  task,
  close,
  showDiscussionLink = true,
  solo = false,
}: {
  task: SocialTask;
  close: () => void;
  showDiscussionLink?: boolean;
  // Solo circles have no reviewers, so tasks can be marked done directly.
  solo?: boolean;
}) {
  const a = useAction();
  const [note, setNote] = useState(""),
    [ids, setIds] = useState<string[]>([]),
    [edit, setEdit] = useState(false);
  const { circle } = useApp();
  const [cancel, setCancel] = useState(false);
  const active = !["VERIFIED", "MISSED", "CANCELLED"].includes(task.status);
  const canEdit =
    active &&
    !task.proof &&
    !task.proofSubmittedAt &&
    new Date(task.dueAt).getTime() > Date.now();
  const canPost =
    canSubmitProof({
      ...task,
      dueAt: new Date(task.dueAt),
      proofSubmittedAt: task.proofSubmittedAt
        ? new Date(task.proofSubmittedAt)
        : null,
    }) &&
    (!task.proof || task.proof.reviewStatus === "CHALLENGED");
  if (edit) return <TaskForm task={task} close={close} />;
  return (
    <Sheet title={task.title} close={close}>
      <View style={[layout.row, { gap: 8, marginTop: -8 }]}>
        <Badge label={statuses[task.status]} tone={tones[task.status]} />
        <T size={13} color={c.muted}>
          Proof due {due(task)}
        </T>
      </View>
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
            disabled={a.busy}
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
      {canPost && (
        <Card prominent title={task.proof ? "Try again" : "Post your proof"}>
          <MediaPicker
            value={ids}
            onChange={setIds}
            recording={{
              task,
              closeEmptyDraft: note || ids.length ? undefined : close,
            }}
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
            disabled={!ids.length || a.busy}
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
              onPress={() => setEdit(true)}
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
                if (a.busy) return;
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
      <View style={{ flexDirection: "row", gap: 6 }}>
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
                borderWidth: on ? 0 : 0,
                opacity: pressed ? 0.7 : 1,
                transform: [{ scale: on ? 1.06 : 1 }],
              })}
            />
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
  const a = useAction();
  const [level, setLevel] = useState(0),
    [journal, setJournal] = useState(""),
    [ids, setIds] = useState<string[]>([]);
  const [selectedFeelings, setFeelings] = useState<string[]>([]);
  const [selectedImpacts, setImpacts] = useState<string[]>([]);
  const [details, setDetails] = useState(false);
  const [search, setSearch] = useState("");
  return (
    <Sheet title="How are you feeling?" close={close}>
      <MoodScale value={level} onChange={setLevel} />
      <Button
        kind="plain"
        compact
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
          <T color={c.muted}>{selectedFeelings.join(", ")}</T>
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
      <MediaPicker value={ids} onChange={setIds} />
      <Notice message={a.error} />
      <Button
        full
        kind="primary"
        label="Share check-in"
        disabled={a.busy}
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
const tickState = (status: SocialTask["status"]) =>
  status === "VERIFIED"
    ? "done"
    : status === "AWAITING_REVIEW"
      ? "review"
      : status === "MISSED"
        ? "missed"
        : status === "CANCELLED"
          ? "off"
          : "open";
export function TaskRow({
  task,
  onPress,
}: {
  task: SocialTask;
  onPress: () => void;
}) {
  const accent = useAccent();
  const open = task.status === "OPEN" || task.status === "RENEGOTIATED";
  const done = task.status === "VERIFIED";
  const meta = [
    open
      ? `Due ${due(task)}`
      : task.status === "AWAITING_REVIEW"
        ? "In review"
        : done
          ? ""
          : statuses[task.status],
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${statuses[task.status]}`}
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
        <Tick state={tickState(task.status)} />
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
        {meta.length > 0 && (
          <T
            size={13}
            color={
              task.status === "AWAITING_REVIEW"
                ? accent
                : task.status === "MISSED"
                  ? c.danger
                  : c.muted
            }
          >
            {meta.join(" · ")}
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
              {verified === total
                ? "All tasks verified"
                : `${open} open  ·  ${pending} in review`}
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
  const [repeat, setRepeat] = useState<SocialRecurringTask>();
  const [log, setLog] = useState<StreakView>();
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
  const plan = todayPlan(data.tasks);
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
      onPress: () => go("/timelapse/record"),
    });
  const recap = <DaySummary day={data.day} plan={plan} />;
  const entry = <Shortcuts items={actions} />;
  return (
    <>
      <Notice message={error} />
      <PendingProofs />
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
                        onPress={() => setLog(streak)}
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
                  setRepeat(item);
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
  // Only this list is polled while a video is processing.
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => invalidatePath("/api/media/pending"), 4000);
    return () => clearInterval(timer);
  }, [processing]);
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
