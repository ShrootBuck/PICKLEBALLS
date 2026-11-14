import { LinearGradient } from "expo-linear-gradient";
import {
  CalendarDays,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  Flame,
  ImagePlus,
  Plus,
  Repeat2,
  Smartphone,
  Smile,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  Image,
  Pressable,
  StyleSheet,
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
import { pickMedia } from "../data/attachments";
import { useAction, useApp, useResource } from "../data/state";
import {
  Button,
  Card,
  c,
  Days,
  Field,
  Glass,
  go,
  Heading,
  Kicker,
  Loading,
  layout,
  Notice,
  Row,
  Section,
  Sheet,
  T,
  Tick,
  useAccent,
} from "../ui/kit";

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
        <View style={layout.wrap}>
          <Button
            label="One time"
            kind={!repeating ? "primary" : "secondary"}
            onPress={() => setRepeating(false)}
          />
          <Button
            icon={Repeat2}
            label="Repeating"
            kind={repeating ? "primary" : "secondary"}
            onPress={() => setRepeating(true)}
          />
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
function TaskDetail({ task, close }: { task: SocialTask; close: () => void }) {
  const a = useAction();
  const [note, setNote] = useState(""),
    [ids, setIds] = useState<string[]>([]),
    [edit, setEdit] = useState(false);
  if (edit) return <TaskForm task={task} close={close} />;
  return (
    <Sheet title={task.title} close={close}>
      <T color={c.muted}>
        {statuses[task.status]} · Due {new Date(task.dueAt).toLocaleString()}
      </T>
      {task.proof && (
        <Button
          label="Open proof and reviews"
          onPress={() => {
            close();
            go(`/posts/proof/${task.proof?.id}`);
          }}
        />
      )}
      {["OPEN", "RENEGOTIATED"].includes(task.status) && (
        <>
          <MediaPicker value={ids} onChange={setIds} />
          <Field
            label="Proof note"
            multiline
            maxLength={5000}
            value={note}
            onChangeText={setNote}
          />
          <Button
            kind="primary"
            label="Submit proof"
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
          <Button
            kind="plain"
            label="Edit task"
            onPress={() => setEdit(true)}
          />
        </>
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
            label={String(label)}
            kind={v === level ? "primary" : "secondary"}
            onPress={() => setLevel(Number(v))}
          />
        ))}
      </View>
      <Button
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
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        layout.row,
        { minHeight: 74, paddingVertical: 12, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <Tick done={task.status === "VERIFIED"} />
      <View style={layout.flex}>
        <T
          weight="500"
          style={task.status === "VERIFIED" ? { color: c.muted } : undefined}
        >
          {task.title}
        </T>
        <T size={12} color={task.status === "VERIFIED" ? c.mint : c.muted}>
          {statuses[task.status]}
          {task.repeat ? " · Repeats" : ""}
        </T>
      </View>
      <ChevronRight size={15} color={c.quiet} />
    </Pressable>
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
  const accent = useAccent();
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
  const done = data.tasks.filter((t) => t.status === "VERIFIED").length;
  return (
    <>
      <Heading
        title="Today"
        action={
          <Button
            icon={Plus}
            label="Add task"
            kind="primary"
            onPress={() => setForm("new")}
          />
        }
      />
      <View
        style={{
          borderRadius: 28,
          overflow: "hidden",
          backgroundColor: "#200e1a",
          minHeight: wide ? 280 : 250,
          padding: wide ? 32 : 24,
          justifyContent: "space-between",
          borderWidth: 1,
          borderColor: "#573047",
        }}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image
            source={require("../../assets/rose-glass.jpg")}
            resizeMode="cover"
            style={{ width: "100%", height: "100%" }}
          />
        </View>
        <LinearGradient
          colors={["#190d1b44", "#190d1b00", "#190d1b99"]}
          style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
        />
        <View style={layout.row}>
          <CalendarDays size={14} color="#f1c5d7" />
          <Kicker color="#f1c5d7">{date}</Kicker>
        </View>
        <View style={{ maxWidth: "72%", marginTop: 28, marginBottom: 24 }}>
          <T size={wide ? 42 : 29} weight="500" style={{ letterSpacing: -1.4 }}>
            {greeting},
          </T>
          <T
            size={wide ? 48 : 36}
            weight="600"
            color="#fac6dd"
            style={{ letterSpacing: -1.8 }}
          >
            {boot?.viewer?.name.split(" ")[0]}.
          </T>
        </View>
        <Glass
          style={{
            alignSelf: "flex-start",
            borderRadius: 18,
            paddingHorizontal: 13,
            paddingVertical: 8,
            maxWidth: "100%",
          }}
        >
          <View style={[layout.row, { gap: 8 }]}>
            <CheckCheck size={15} color="#fac6dd" />
            <T size={12} weight="500" style={{ flexShrink: 1 }}>
              {done} of {data.tasks.length} tasks verified
            </T>
          </View>
        </Glass>
      </View>
      <Notice message={error} />
      <PendingProofs />
      <View
        style={{
          flexDirection: wide ? "row" : "column",
          gap: 28,
          alignItems: "stretch",
        }}
      >
        <View style={{ flex: wide ? 1.45 : undefined, gap: 28, minWidth: 0 }}>
          <Section
            title="Your tasks"
            action={
              <T size={13} color={c.muted}>
                {
                  data.tasks.filter(
                    (t) => t.status === "OPEN" || t.status === "RENEGOTIATED",
                  ).length
                }{" "}
                to do
              </T>
            }
          >
            <Card>
              {data.tasks.length ? (
                data.tasks.map((item, index) => (
                  <View
                    key={item.id}
                    style={
                      index
                        ? { borderTopWidth: 1, borderTopColor: c.edge }
                        : undefined
                    }
                  >
                    <TaskRow task={item} onPress={() => setTask(item.id)} />
                  </View>
                ))
              ) : (
                <Row
                  icon={ClipboardList}
                  title="Your day is open"
                  detail="Add the first task you want to finish."
                  onPress={() => setForm("new")}
                />
              )}
            </Card>
          </Section>
          {data.recurring.length > 0 && (
            <Section title="Repeating tasks">
              <Card>
                {data.recurring.map((item) => (
                  <Row
                    key={item.id}
                    icon={Repeat2}
                    title={item.title}
                    detail={
                      item.paused
                        ? "Paused"
                        : item.weekdays
                            .map(
                              (d) =>
                                [
                                  "Sun",
                                  "Mon",
                                  "Tue",
                                  "Wed",
                                  "Thu",
                                  "Fri",
                                  "Sat",
                                ][d],
                            )
                            .join(" · ")
                    }
                    onPress={() => setRepeat(item)}
                  />
                ))}
              </Card>
            </Section>
          )}
        </View>
        <View style={{ flex: wide ? 1 : undefined, gap: 28, minWidth: 0 }}>
          <Section title="Check in">
            <Card
              style={{ backgroundColor: "#242029", borderColor: "#3c323e" }}
            >
              <Row
                icon={Smile}
                color={accent}
                title="How are you feeling?"
                detail={
                  data.mood === null
                    ? "Share a moment with your circle."
                    : "Add another check-in for today."
                }
                onPress={() => setForm("mood")}
              />
            </Card>
          </Section>
          <Section title="Circle activity">
            <Card>
              <Row
                icon={CheckCheck}
                color={c.mint}
                title="Review posts"
                detail={
                  data.verdicts
                    ? `${data.verdicts} waiting for your verdict`
                    : "You're caught up"
                }
                onPress={() => go("/squad")}
              />
              <Row
                icon={Flame}
                color={c.amber}
                title="Streaks"
                detail={
                  data.streaks.length
                    ? `${data.streaks.length} to log today`
                    : "View your habits"
                }
                onPress={() => go("/streaks")}
              />
              <Row
                icon={Smartphone}
                title="Weekly screen time"
                detail={data.screenTimeDue ? "Screenshot due" : "Submitted"}
                onPress={() => go("/screen-time")}
              />
            </Card>
          </Section>
        </View>
      </View>
      {form === "new" && <TaskForm close={() => setForm(null)} />}
      {form === "mood" && <MoodForm close={() => setForm(null)} />}
      {task && <TaskDetail task={task} close={() => setTask(undefined)} />}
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
