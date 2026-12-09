import { useIsFocused } from "expo-router";
import {
  CheckCheck,
  ClipboardList,
  Flame,
  ImagePlus,
  MessageCircle,
  Pencil,
  Plus,
  Repeat2,
  Smartphone,
  Smile,
  Timer,
  Trash2,
  UserPlus,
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
import { ScreenTimeForm } from "./more";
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
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  photosOnly?: boolean;
  multiple?: boolean;
  /** Small inline controls, for comment and verdict boxes. */
  compact?: boolean;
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
        <Card
          prominent
          title={task.proof ? "Try again" : "Post your proof"}
          detail="Show your circle you did it."
        >
          {timelapseSupported && (
            <Button
              full
              icon={Timer}
              label="Record a timelapse"
              onPress={() => {
                close();
                go(
                  `/timelapse/record?task=${encodeURIComponent(task.id)}&focus=${encodeURIComponent(task.title)}`,
                );
              }}
            />
          )}
          <MediaPicker value={ids} onChange={setIds} />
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
        ? "Waiting for your circle's verdict"
        : done
          ? ""
          : statuses[task.status],
    task.repeat ? "Repeats" : "",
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
          alignItems: "flex-start",
          paddingVertical: 13,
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
    </Pressable>
  );
}
/** Today's progress: a count, a bar and what is still in motion. */
function Progress({ tasks }: { tasks: SocialTask[] }) {
  const accent = useAccent();
  const count = (...status: SocialTask["status"][]) =>
    tasks.filter((t) => status.includes(t.status)).length;
  const done = count("VERIFIED");
  const open = count("OPEN", "RENEGOTIATED");
  const review = count("AWAITING_REVIEW");
  const total = tasks.length;
  const ratio = total ? done / total : 0;
  return (
    <View style={[surface, { padding: 16, gap: 12 }]}>
      <View style={[layout.row, { alignItems: "baseline", gap: 6 }]}>
        <T
          size={34}
          weight="600"
          style={{ lineHeight: 38, fontVariant: ["tabular-nums"] }}
        >
          {done}
        </T>
        <T size={17} color={c.muted} style={{ fontVariant: ["tabular-nums"] }}>
          / {total} verified
        </T>
        <View style={layout.flex} />
        {total > 0 && done === total && (
          <T size={14} weight="600" color={c.mint}>
            All done
          </T>
        )}
      </View>
      <View
        style={{
          height: 6,
          borderRadius: 3,
          backgroundColor: "rgba(255,255,255,0.08)",
          overflow: "hidden",
        }}
      >
        <View
          style={{
            width: `${Math.round(ratio * 100)}%`,
            height: 6,
            borderRadius: 3,
            backgroundColor: done === total && total ? c.mint : accent,
          }}
        />
      </View>
      <View style={[layout.row, { gap: 16 }]}>
        <T size={13} color={c.muted}>
          <T size={13} weight="600" color={open ? c.text : c.muted}>
            {open}
          </T>{" "}
          need proof
        </T>
        <T size={13} color={c.muted}>
          <T size={13} weight="600" color={review ? accent : c.muted}>
            {review}
          </T>{" "}
          in review
        </T>
      </View>
    </View>
  );
}
export function Today({ initialTask }: { initialTask?: string }) {
  const { boot, circle } = useApp();
  const { data, error } = useResource<MobileToday>("/api/mobile/today");
  const [form, setForm] = useState<"new" | "mood" | "screen-time" | null>(null),
    [taskId, setTask] = useState<string | undefined>(initialTask),
    [repeat, setRepeat] = useState<SocialRecurringTask>(),
    [log, setLog] = useState<StreakView>();
  useEffect(() => setTask(initialTask), [initialTask]);
  const { width } = useWindowDimensions();
  const wide = width >= 980;
  const focused = useIsFocused();
  const ready = focused && Boolean(data && circle);
  useEffect(() => {
    if (ready) markTaskListInteractive();
  }, [ready]);
  if (!data || !circle) return <Loading error={error} />;
  const task = data.tasks.find((t) => t.id === taskId);
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: circle.timeZone,
    }).format(new Date()),
  );
  const greeting =
    hour < 5
      ? "Up late"
      : hour < 12
        ? "Good morning"
        : hour < 17
          ? "Good afternoon"
          : "Good evening";
  const date = new Date(`${data.day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
  return (
    <>
      <View style={{ gap: 2, paddingHorizontal: 4, marginTop: -8 }}>
        <T size={15} color={c.muted}>
          {date}
        </T>
        <T size={15} color={c.muted}>
          {greeting}, {boot?.viewer?.name.split(" ")[0]}
        </T>
      </View>
      {data.tasks.length > 0 && <Progress tasks={data.tasks} />}
      <Notice message={error} />
      <PendingProofs />
      <View
        style={{
          flexDirection: wide ? "row" : "column",
          gap: wide ? 28 : 24,
          alignItems: wide ? "flex-start" : "stretch",
        }}
      >
        <View style={{ flex: wide ? 1 : undefined, gap: 24, minWidth: 0 }}>
          <Section
            title="Your tasks"
            detail={
              data.solo
                ? "Mark each one done, or post proof, by its deadline."
                : "Post proof by each deadline."
            }
            action={
              <Button
                compact
                kind="secondary"
                icon={Plus}
                label="Add"
                onPress={() => setForm("new")}
              />
            }
          >
            {data.tasks.length ? (
              <Card list>
                {data.tasks.map((item) => (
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
                  title="Your day is open"
                  detail="Add the first thing you want to finish."
                  action={
                    <Button
                      icon={Plus}
                      label="Add a task"
                      kind="primary"
                      onPress={() => setForm("new")}
                    />
                  }
                />
              </View>
            )}
            {data.recurring.length > 0 && (
              <Card list>
                {data.recurring.map((item) => (
                  <Row
                    key={item.id}
                    icon={Repeat2}
                    color={c.muted}
                    title={item.title}
                    detail={
                      item.paused
                        ? "Paused"
                        : `Repeats ${item.weekdays.map((d) => dayNames[d]).join(", ")}`
                    }
                    onPress={() => setRepeat(item)}
                  />
                ))}
              </Card>
            )}
          </Section>
        </View>
        <View style={{ width: wide ? 340 : undefined, gap: 24, minWidth: 0 }}>
          {data.solo && (
            <Card title="It's just you in here">
              <T color={c.muted}>
                Pickle Balls works best with friends keeping each other honest.
                Until then, you can mark tasks done without posting proof.
              </T>
              {circle.role === "OWNER" ? (
                <Button
                  icon={UserPlus}
                  kind="primary"
                  label="Invite friends"
                  onPress={() => go("/admin")}
                />
              ) : (
                <T size={13} color={c.muted}>
                  Only the circle owner can make invite links.
                </T>
              )}
            </Card>
          )}
          <Section title="Keep it going">
            <Card list>
              {!data.solo && (
                <Row
                  icon={CheckCheck}
                  title={
                    data.verdicts
                      ? `${data.verdicts} ${data.verdicts === 1 ? "post needs" : "posts need"} your verdict`
                      : "You're caught up on reviews"
                  }
                  color={data.verdicts ? undefined : c.muted}
                  onPress={() => go("/squad")}
                />
              )}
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
                      kind="secondary"
                      label={streak.kind === "QUIT" ? "Slip" : "Log"}
                      onPress={() => setLog(streak)}
                    />
                  }
                />
              ))}
              {data.screenTimeDue && (
                <Row
                  icon={Smartphone}
                  title="Weekly screen time is due"
                  detail="Post last week's screenshot."
                  onPress={() => setForm("screen-time")}
                />
              )}
              <Row
                icon={Smile}
                title="How are you feeling?"
                detail={
                  data.mood === null
                    ? "Check in with your circle."
                    : "Add another check-in."
                }
                onPress={() => setForm("mood")}
              />
            </Card>
          </Section>
        </View>
      </View>
      {form === "new" && <TaskForm close={() => setForm(null)} />}
      {form === "mood" && <MoodForm close={() => setForm(null)} />}
      {form === "screen-time" && <ScreenTimeForm close={() => setForm(null)} />}
      {task && (
        <TaskDetail
          task={task}
          solo={data.solo}
          close={() => setTask(undefined)}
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
