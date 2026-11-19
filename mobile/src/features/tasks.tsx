import {
  CheckCheck,
  ChevronRight,
  ClipboardList,
  Flame,
  ImagePlus,
  Plus,
  Repeat2,
  Smartphone,
  Smile,
  Timer,
  UserPlus,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { searchFeelings } from "../../../lib/feelings";
import type { MobileToday } from "../../../lib/mobile-types";
import { impacts, journalPrompts } from "../../../lib/mood";
import type {
  SocialRecurringTask,
  SocialTask,
} from "../../../lib/social-types";
import { canSubmitProof } from "../../../lib/task-policy";
import { pickMedia } from "../data/attachments";
import { useAction, useApp, useResource } from "../data/state";
import { timelapseSupported } from "../data/timelapses";
import {
  Badge,
  Button,
  Card,
  c,
  Days,
  Empty,
  Field,
  go,
  Kicker,
  Loading,
  layout,
  Notice,
  Row,
  Segmented,
  Sheet,
  T,
  Tick,
  useAccent,
} from "../ui/kit";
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
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  photosOnly?: boolean;
  multiple?: boolean;
}) {
  const { circle } = useApp();
  const [status, setStatus] = useState(""),
    [error, setError] = useState("");
  return (
    <View style={{ gap: 8 }}>
      <Button
        kind="outline"
        icon={ImagePlus}
        label={
          status ||
          (value.length
            ? `${value.length} attached · Change`
            : photosOnly
              ? "Choose screenshot"
              : "Attach photos or video")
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
      {!photosOnly && (
        <TimelapseAttach
          disabled={!!status}
          onAttach={(id) =>
            onChange(multiple ? [...value, id].slice(-6) : [id])
          }
        />
      )}
      {value.length > 0 && (
        <Button
          kind="plain"
          compact
          label="Remove attachments"
          onPress={() => onChange([])}
        />
      )}
      <Notice message={error} />
    </View>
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
        <View style={{ gap: 6 }}>
          <Field
            label="Due date (optional)"
            value={dueDay}
            onChangeText={setDueDay}
            maxLength={10}
            autoCorrect={false}
            placeholder="YYYY-MM-DD"
          />
          <T size={13} color={c.muted}>
            {dueDay
              ? `Proof is due at the end of this day in ${circle?.timeZone ?? "your circle’s timezone"}.`
              : "Leave blank for the usual 24 hours."}
          </T>
        </View>
      )}
      {repeating && <Days value={days} onChange={setDays} />}
      <Notice message={a.error} />
      <View style={layout.wrap}>
        <Button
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
            kind="danger"
            label={remove ? "Confirm delete" : "Delete"}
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
      <View style={layout.wrap}>
        <Badge label={statuses[task.status]} tone={tones[task.status]} />
        <T size={13} color={c.muted}>
          Proof due {due(task)}
        </T>
      </View>
      {task.proof && (
        <Button
          full
          label="Open proof and reviews"
          onPress={() => {
            close();
            go(`/posts/proof/${task.proof?.id}`);
          }}
        />
      )}
      {canPost && solo && !task.proof && !task.proofSubmittedAt && (
        <>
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
          <T size={13} color={c.muted}>
            You're the only one in this circle, so a photo is optional.
          </T>
        </>
      )}
      {canPost && (
        <>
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
            label="Proof note"
            multiline
            maxLength={500}
            value={note}
            onChangeText={setNote}
          />
          <Button
            full
            kind="primary"
            label={task.proof ? "Replace proof" : "Submit proof"}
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
        </>
      )}
      {showDiscussionLink && (
        <Button
          label="Discuss task"
          kind="outline"
          onPress={() => {
            close();
            go(`/tasks/${task.id}`);
          }}
        />
      )}
      {canEdit && (
        <Button kind="plain" label="Edit task" onPress={() => setEdit(true)} />
      )}
      {active && !canEdit && (
        <Button
          kind="danger"
          label={cancel ? "Confirm cancellation" : "Cancel task"}
          disabled={a.busy}
          onPress={() => {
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
      {cancel && (
        <T color={c.muted}>
          Cancelling removes the proof and its discussion. The task stays in
          your history.
        </T>
      )}
      <Notice message={a.error} />
    </Sheet>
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
      <View style={layout.wrap}>
        {[
          [-100, "Very low"],
          [-66, "Low"],
          [-33, "A little low"],
          [0, "Neutral"],
          [33, "Pretty good"],
          [66, "Good"],
          [100, "Great"],
        ].map(([v, label]) => (
          <Button
            key={v}
            compact
            kind="outline"
            label={String(label)}
            selected={v === level}
            onPress={() => setLevel(Number(v))}
          />
        ))}
      </View>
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
export function TaskRow({
  task,
  onPress,
}: {
  task: SocialTask;
  onPress: () => void;
}) {
  const open = task.status === "OPEN" || task.status === "RENEGOTIATED";
  const done = task.status === "VERIFIED";
  const meta = [
    open ? `Proof due ${due(task)}` : "",
    task.repeat
      ? `Repeats ${task.repeat.weekdays.map((d) => dayNames[d]).join(", ")}`
      : "",
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        {
          gap: 12,
          alignItems: "flex-start",
          paddingVertical: 16,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <View style={{ marginTop: 1 }}>
        <Tick done={done} />
      </View>
      <View style={[layout.flex, { gap: 3 }]}>
        <T size={15} weight="500" color={done ? c.muted : c.text}>
          {task.title}
        </T>
        {meta.length > 0 && (
          <T size={13} color={c.muted}>
            {meta.join(" · ")}
          </T>
        )}
      </View>
      <Badge label={statuses[task.status]} tone={tones[task.status]} />
      <ChevronRight size={16} color={c.quiet} style={{ marginTop: 3 }} />
    </Pressable>
  );
}
function Stat({
  value,
  total,
  label,
  progress,
  first = false,
}: {
  value: number;
  total?: number;
  label: string;
  progress?: number;
  first?: boolean;
}) {
  const accent = useAccent();
  const { width } = useWindowDimensions();
  const pad = width >= 768 ? 20 : 14;
  return (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        paddingVertical: pad - 2,
        paddingLeft: first ? 0 : pad,
        paddingRight: pad,
        borderLeftWidth: first ? 0 : 1,
        borderLeftColor: c.edge,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "baseline" }}>
        <T
          size={26}
          weight="600"
          style={{ lineHeight: 28, fontVariant: ["tabular-nums"] }}
        >
          {value}
        </T>
        {total != null && (
          <T size={15} color={c.muted}>
            /{total}
          </T>
        )}
      </View>
      <T size={12} color={c.muted} lines={1} style={{ marginTop: 5 }}>
        {label}
      </T>
      {progress != null && (
        <View
          style={{
            position: "absolute",
            left: 0,
            right: pad,
            bottom: -1,
            height: 2,
            backgroundColor: c.edge,
          }}
        >
          <View
            style={{
              width: `${Math.round(progress * 100)}%`,
              height: 2,
              backgroundColor: accent,
            }}
          />
        </View>
      )}
    </View>
  );
}
export function Today({ initialTask }: { initialTask?: string }) {
  const { boot, circle } = useApp();
  const { data, error } = useResource<MobileToday>("/api/mobile/today");
  const [form, setForm] = useState<"new" | "mood" | null>(null),
    [taskId, setTask] = useState<string | undefined>(initialTask),
    [repeat, setRepeat] = useState<SocialRecurringTask>();
  useEffect(() => setTask(initialTask), [initialTask]);
  const { width } = useWindowDimensions();
  const wide = width >= 980;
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
  const count = (...status: SocialTask["status"][]) =>
    data.tasks.filter((t) => status.includes(t.status)).length;
  const done = count("VERIFIED");
  return (
    <>
      <View style={{ gap: 8 }}>
        <Kicker>{date}</Kicker>
        <T size={wide ? 34 : 28} weight="600">
          {greeting}, {boot?.viewer?.name.split(" ")[0]}
        </T>
      </View>
      <View
        style={{
          flexDirection: "row",
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: c.edge,
        }}
      >
        <Stat
          first
          value={done}
          total={data.tasks.length}
          label="Verified"
          progress={data.tasks.length ? done / data.tasks.length : 0}
        />
        <Stat value={count("OPEN", "RENEGOTIATED")} label="Need proof" />
        <Stat value={count("AWAITING_REVIEW")} label="In review" />
      </View>
      <Notice message={error} />
      <PendingProofs />
      <View
        style={{
          flexDirection: wide ? "row" : "column",
          gap: wide ? 28 : 20,
          alignItems: wide ? "flex-start" : "stretch",
        }}
      >
        <View style={{ flex: wide ? 1 : undefined, gap: 20, minWidth: 0 }}>
          <Card
            list
            prominent
            title="Your tasks"
            detail={
              data.solo
                ? "Mark each task done or post proof by its deadline."
                : "Post proof by each task’s deadline."
            }
            action={
              <Button
                compact
                icon={Plus}
                label="Add task"
                kind="primary"
                onPress={() => setForm("new")}
              />
            }
          >
            {data.tasks.length ? (
              data.tasks.map((item) => (
                <TaskRow
                  key={item.id}
                  task={item}
                  onPress={() => setTask(item.id)}
                />
              ))
            ) : (
              <View style={{ paddingVertical: 16 }}>
                <Empty
                  icon={ClipboardList}
                  title="Your day is open"
                  detail="Add the first task you want to finish."
                  action={
                    <Button
                      icon={Plus}
                      label="Add task"
                      kind="outline"
                      onPress={() => setForm("new")}
                    />
                  }
                />
              </View>
            )}
          </Card>
          {data.recurring.length > 0 && (
            <Card list title="Repeating tasks">
              {data.recurring.map((item) => (
                <Row
                  key={item.id}
                  icon={Repeat2}
                  color={c.muted}
                  title={item.title}
                  detail={
                    item.paused
                      ? "Paused"
                      : item.weekdays.map((d) => dayNames[d]).join(", ")
                  }
                  onPress={() => setRepeat(item)}
                />
              ))}
            </Card>
          )}
        </View>
        <View style={{ width: wide ? 320 : undefined, gap: 20, minWidth: 0 }}>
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
          <Card list title="Needs your attention">
            <Row
              icon={CheckCheck}
              title={
                data.verdicts
                  ? `${data.verdicts} ${data.verdicts === 1 ? "post needs" : "posts need"} your verdict`
                  : "You're caught up"
              }
              detail="Review posts from your circle."
              onPress={() => go("/squad")}
            />
            <Row
              icon={Smartphone}
              title="Weekly screen time"
              detail={data.screenTimeDue ? "Screenshot due" : "Submitted"}
              onPress={() => go("/screen-time")}
            />
          </Card>
          <Card
            list
            title="Keep your streaks going"
            action={
              <Button
                compact
                kind="plain"
                label="All streaks"
                onPress={() => go("/streaks")}
              />
            }
          >
            {data.streaks.length ? (
              data.streaks.map((streak) => (
                <Row
                  key={streak.id}
                  icon={Flame}
                  color={c.amber}
                  title={streak.title}
                  detail={`${streak.summary.current} ${streak.summary.current === 1 ? "day" : "days"} in a row. Log today.`}
                  onPress={() => go(`/streaks/${streak.id}`)}
                />
              ))
            ) : (
              <Row
                icon={Flame}
                color={c.amber}
                title="Nothing to log right now"
                detail="Your habits are up to date."
                onPress={() => go("/streaks")}
              />
            )}
          </Card>
          <Card list>
            <Row
              icon={Smile}
              title="How are you feeling?"
              detail={
                data.mood === null
                  ? "Check in with your circle."
                  : "Add another check-in for today."
              }
              onPress={() => setForm("mood")}
            />
          </Card>
        </View>
      </View>
      {form === "new" && <TaskForm close={() => setForm(null)} />}
      {form === "mood" && <MoodForm close={() => setForm(null)} />}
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
    </>
  );
}

function PendingProofs() {
  const { refresh } = useApp();
  const { data } = useResource<{
    pending: {
      id: string;
      proofId: string | null;
      error: string | null;
      progress: number;
    }[];
  }>("/api/media/pending");
  const action = useAction();
  const processing = data?.pending.some((item) => !item.proofId && !item.error);
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [processing, refresh]);
  return (
    <>
      {data?.pending
        .filter((item) => !item.proofId)
        .map((item) => (
          <Card key={item.id}>
            <T>{item.error ?? `Preparing your proof, ${item.progress}%`}</T>
            {item.error && (
              <View style={layout.wrap}>
                {["retry", "dismiss"].map((kind) => (
                  <Button
                    key={kind}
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
            )}
          </Card>
        ))}
      <Notice message={action.error} />
    </>
  );
}
