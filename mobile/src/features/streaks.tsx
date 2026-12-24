import { Stack } from "expo-router";
import {
  Check,
  ChevronRight,
  Flame,
  Lock,
  Plus,
  RotateCcw,
  X,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import type { SocialAuthor } from "../../../lib/social-types";
import type { StreakHistoryDay, StreakView } from "../../../lib/streak-policy";
import { useAction, useApp, useResource } from "../data/state";
import {
  Avatar,
  alpha,
  Badge,
  Button,
  Card,
  c,
  Days,
  Empty,
  Field,
  go,
  Heading,
  Loading,
  layout,
  Notice,
  Row,
  Section,
  Segmented,
  Sheet,
  T,
  Tabs,
  useTheme,
} from "../ui/kit";

export function StreakForm({
  streak,
  close,
}: {
  streak?: StreakView;
  close: () => void;
}) {
  const { circle } = useApp();
  const a = useAction();
  const [title, setTitle] = useState(streak?.title ?? ""),
    [kind, setKind] = useState(streak?.kind ?? "BUILD"),
    [visibility, setVisibility] = useState(streak?.visibility ?? "CIRCLE"),
    [days, setDays] = useState(streak?.weekdays ?? [0, 1, 2, 3, 4, 5, 6]),
    [units, setUnits] = useState(streak?.dailyUnits?.toString() ?? ""),
    [unitLabel, setUnitLabel] = useState(streak?.unitLabel ?? ""),
    [cost, setCost] = useState(
      streak?.dailyCostCents ? String(streak.dailyCostCents / 100) : "",
    );
  return (
    <Sheet title={streak ? "Edit streak" : "Start a streak"} close={close}>
      <Field
        label="Habit"
        placeholder="Read every day"
        maxLength={80}
        value={title}
        onChangeText={setTitle}
      />
      {!streak && (
        <>
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: "BUILD", label: "Build a habit" },
              { value: "QUIT", label: "Quit a habit" },
            ]}
          />
          <Segmented
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: "CIRCLE", label: "Share with circle" },
              { value: "PRIVATE", label: "Private", icon: Lock },
            ]}
          />
        </>
      )}
      {kind === "BUILD" && <Days value={days} onChange={setDays} />}
      <Field
        label="Daily amount (optional)"
        keyboardType="decimal-pad"
        value={units}
        onChangeText={setUnits}
      />
      <Field
        label="Unit (optional)"
        placeholder="pages, miles, cups"
        maxLength={24}
        value={unitLabel}
        onChangeText={setUnitLabel}
      />
      {kind === "QUIT" && (
        <Field
          label="Daily cost in dollars (optional)"
          keyboardType="decimal-pad"
          value={cost}
          onChangeText={setCost}
        />
      )}
      <Notice message={a.error} />
      <Button
        full
        label={a.busy ? "Saving…" : streak ? "Save changes" : "Start streak"}
        kind="primary"
        disabled={a.busy || !title.trim() || !days.length}
        onPress={() =>
          a.run(async () => {
            const details = {
              title,
              dailyUnits: units ? Number(units) : null,
              unitLabel: unitLabel.trim() || null,
              dailyCostCents:
                kind === "QUIT" && cost ? Math.round(Number(cost) * 100) : null,
              weekdays: kind === "BUILD" ? days : [0, 1, 2, 3, 4, 5, 6],
            };
            await a.mutate(
              streak ? `/api/streaks/${streak.id}` : "/api/streaks",
              streak ? "PATCH" : "POST",
              {
                ...details,
                ...(streak
                  ? { action: "details" }
                  : { circleId: circle?.id, kind, visibility }),
              },
            );
            close();
          })
        }
      />
    </Sheet>
  );
}
function Week({ streak }: { streak: StreakView }) {
  const accent = useTheme().accent;
  return (
    <View style={[layout.row, { gap: 6 }]}>
      {streak.summary.week.map(({ day, state }) => {
        const date = new Date(`${day}T12:00:00Z`);
        const today = day === streak.summary.week.at(-1)?.day;
        const done = state === "done";
        const failed = state === "slipped" || state === "missed";
        const tint = done
          ? accent
          : failed
            ? c.danger
            : state === "pending"
              ? c.text
              : c.quiet;
        return (
          <View
            key={day}
            accessible
            accessibilityLabel={`${day}, ${state}`}
            style={{ flex: 1, alignItems: "center", gap: 6 }}
          >
            <T size={12} weight="500" color={today ? c.text : c.muted}>
              {date.toLocaleDateString("en-US", {
                weekday: "narrow",
                timeZone: "UTC",
              })}
            </T>
            <View
              style={{
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: 15,
                borderWidth: today ? 1.5 : 0,
                borderColor: tint,
                backgroundColor: done
                  ? accent
                  : failed
                    ? alpha(c.danger, 0.13)
                    : c.subtle,
              }}
            >
              {done ? (
                <Check color={c.onAccent} size={15} strokeWidth={2.8} />
              ) : failed ? (
                <X color={c.danger} size={14} />
              ) : (
                <T size={12} weight="600" color={tint}>
                  {date.getUTCDate()}
                </T>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function StreakCard({
  streak,
  link = true,
}: {
  streak: StreakView;
  link?: boolean;
}) {
  const [logging, setLogging] = useState(false);
  const { current, longest, week } = streak.summary;
  const canLog =
    link &&
    streak.mine &&
    streak.status === "ACTIVE" &&
    !streak.break &&
    streak.kind === "BUILD" &&
    week.at(-1)?.state === "pending";
  const body = (
    <>
      <View style={layout.row}>
        <View style={layout.flex}>
          <T weight="600" size={18}>
            {streak.title}
          </T>
          <T color={c.muted} size={13}>
            {streak.break
              ? "On break"
              : streak.kind === "BUILD"
                ? "Building"
                : "Quitting"}{" "}
            · Best {longest}
            {streak.visibility === "PRIVATE" ? " · Private" : ""}
          </T>
        </View>
        <View style={[layout.row, { gap: 4 }]}>
          <Flame color={c.amber} size={20} fill={alpha(c.amber, 0.16)} />
          <T weight="700" color={c.amber} size={23}>
            {current}
          </T>
          <T size={13} color={c.amber}>
            {current === 1 ? "day" : "days"}
          </T>
        </View>
        {link && <ChevronRight size={16} color={c.quiet} />}
      </View>
      <Week streak={streak} />
    </>
  );
  return (
    <Card>
      {link ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${streak.title}, ${current} day streak, best ${longest}`}
          onPress={() => go(`/streaks/${streak.id}`)}
          style={({ pressed }) => ({ gap: 14, opacity: pressed ? 0.7 : 1 })}
        >
          {body}
        </Pressable>
      ) : (
        body
      )}
      {canLog && (
        <Button
          full
          selected
          icon={Plus}
          label="Log today"
          onPress={() => setLogging(true)}
        />
      )}
      {logging && <LogForm streak={streak} close={() => setLogging(false)} />}
    </Card>
  );
}

export function Streaks({ memberId }: { memberId?: string }) {
  const { width } = useWindowDimensions();
  const columns = width >= 850 && !memberId;
  const path = memberId
    ? `/api/mobile/member-streaks?id=${encodeURIComponent(memberId)}`
    : "/api/mobile/streaks";
  const { data, error } = useResource<{
    mine?: StreakView[];
    circle?: { member: SocialAuthor; streaks: StreakView[] }[];
    active?: StreakView[];
    retired?: StreakView[];
  }>(path);
  const [form, setForm] = useState(false);
  const [scope, setScope] = useState<"mine" | "circle">("mine");
  const grid = (streaks: StreakView[]) => (
    <View
      style={{
        flexDirection: columns ? "row" : "column",
        flexWrap: columns ? "wrap" : "nowrap",
        justifyContent: columns ? "space-between" : undefined,
        gap: 14,
      }}
    >
      {streaks.map((streak) => (
        <View key={streak.id} style={columns ? { width: "49%" } : undefined}>
          <StreakCard streak={streak} />
        </View>
      ))}
    </View>
  );
  const active = data?.mine ?? data?.active ?? [];
  return (
    <>
      {!memberId && (
        <View style={[layout.row, { gap: 14 }]}>
          <View style={layout.flex}>
            <Tabs
              fill
              value={scope}
              onChange={setScope}
              options={[
                { value: "mine", label: "Yours" },
                { value: "circle", label: "Circle" },
              ]}
            />
          </View>
          <Button
            kind="primary"
            icon={Plus}
            compact
            label="New"
            onPress={() => setForm(true)}
          />
        </View>
      )}
      {!data ? (
        <Loading error={error} />
      ) : scope === "circle" ? (
        data.circle?.length ? (
          data.circle.map((group) => (
            <View key={group.member.id} style={{ gap: 10 }}>
              <Pressable
                accessibilityRole="link"
                onPress={() => go(`/members/${group.member.id}`)}
                style={layout.row}
              >
                <Avatar person={group.member} size={32} />
                <T size={16} weight="600">
                  {group.member.name}
                </T>
              </Pressable>
              {grid(group.streaks)}
            </View>
          ))
        ) : (
          <Empty icon={Flame} title="No shared streaks yet" />
        )
      ) : (
        <>
          {active.length ? (
            grid(active)
          ) : (
            <Empty
              icon={Flame}
              title="No active streaks"
              detail={
                memberId ? undefined : "Tap New to start tracking a habit."
              }
            />
          )}
          {!!data.retired?.length && (
            <Section title="Retired">{grid(data.retired)}</Section>
          )}
        </>
      )}
      {form && <StreakForm close={() => setForm(false)} />}
    </>
  );
}

export function LogForm({
  streak,
  close,
}: {
  streak: StreakView;
  close: () => void;
}) {
  const a = useAction();
  const [day, setDay] = useState(streak.summary.today),
    [note, setNote] = useState(""),
    [units, setUnits] = useState(streak.dailyUnits?.toString() ?? "");
  return (
    <Sheet
      title={streak.kind === "QUIT" ? "Log a slip" : "Log progress"}
      close={close}
    >
      {streak.kind === "BUILD" && (
        <>
          <Segmented
            value={day}
            onChange={setDay}
            options={[
              { value: streak.summary.yesterday, label: "Yesterday" },
              { value: streak.summary.today, label: "Today" },
            ]}
          />
          {streak.unitLabel && (
            <Field
              label={streak.unitLabel}
              keyboardType="decimal-pad"
              value={units}
              onChangeText={setUnits}
            />
          )}
        </>
      )}
      <Field
        label="Note (optional)"
        multiline
        maxLength={500}
        value={note}
        onChangeText={setNote}
      />
      <Notice message={a.error} />
      <Button
        full
        kind="primary"
        label="Save log"
        disabled={a.busy}
        onPress={() =>
          a.run(async () => {
            await a.mutate(
              `/api/streaks/${streak.id}/entries`,
              "POST",
              streak.kind === "QUIT"
                ? { action: "slip", note }
                : {
                    action: "log",
                    day,
                    note,
                    units: units ? Number(units) : null,
                  },
            );
            close();
          })
        }
      />
    </Sheet>
  );
}
export function StreakDetail({ id }: { id: string }) {
  const { data, error } = useResource<{
    streak: StreakView;
    history: StreakHistoryDay[];
    events: { id: string; kind: string; count: number; createdAt: string }[];
  }>(`/api/mobile/streak?id=${id}`);
  const [form, setForm] = useState<
    "edit" | "log" | "pause" | "delete" | "retire" | null
  >(null);
  const a = useAction();
  if (!data) return <Loading error={error} />;
  const s = data.streak;
  const change = (body: unknown) =>
    a.run(async () => {
      await a.mutate(`/api/streaks/${id}`, "PATCH", body);
      setForm(null);
    });
  return (
    <>
      <Heading title={s.title} detail={s.mine ? "Your streak" : s.owner.name} />
      <StreakCard streak={s} link={false} />
      <Notice message={a.error} />
      {s.mine && s.status === "ACTIVE" && (
        <>
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Menu
              icon="ellipsis"
              accessibilityLabel="Streak options"
            >
              <Stack.Toolbar.MenuAction
                icon="pencil"
                onPress={() => setForm("edit")}
              >
                Edit
              </Stack.Toolbar.MenuAction>
              <Stack.Toolbar.MenuAction
                icon={s.break ? "play" : "pause"}
                onPress={() =>
                  s.break ? change({ action: "resume" }) : setForm("pause")
                }
              >
                {s.break ? "Resume" : "Take a break"}
              </Stack.Toolbar.MenuAction>
              <Stack.Toolbar.MenuAction
                icon="archivebox"
                onPress={() => setForm("retire")}
              >
                Retire
              </Stack.Toolbar.MenuAction>
              <Stack.Toolbar.MenuAction
                icon="trash"
                destructive
                onPress={() => setForm("delete")}
              >
                Delete
              </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
          </Stack.Toolbar>
          {!s.break && (
            <Button
              full
              kind={s.kind === "QUIT" ? "secondary" : "primary"}
              label={s.kind === "QUIT" ? "Log a slip" : "Log progress"}
              onPress={() => setForm("log")}
            />
          )}
          {s.break && (
            <Button
              full
              label="Resume streak"
              disabled={a.busy}
              onPress={() => change({ action: "resume" })}
            />
          )}
        </>
      )}
      {!s.mine && s.status === "ACTIVE" && (
        <Button
          label={s.nudged ? "Nudged today" : "Send a nudge"}
          disabled={s.nudged || a.busy}
          onPress={() =>
            a.run(async () => {
              await a.mutate(`/api/streaks/${id}/nudge`, "POST", {});
            })
          }
        />
      )}
      <Section title="History">
        <Card list>
          {data.history.map((day) => (
            <View key={day.day} style={{ paddingVertical: 12, gap: 6 }}>
              <View style={[layout.row, { justifyContent: "space-between" }]}>
                <T weight="500">
                  {new Date(`${day.day}T12:00:00Z`).toLocaleDateString(
                    "en-US",
                    {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      timeZone: "UTC",
                    },
                  )}
                </T>
                <Badge
                  tone={
                    day.state === "done"
                      ? "success"
                      : day.state === "slipped" || day.state === "missed"
                        ? "danger"
                        : "neutral"
                  }
                  label={day.state.replace(/^./, (letter) =>
                    letter.toUpperCase(),
                  )}
                />
              </View>
              {day.entries.map((entry) => (
                <View key={entry.id} style={{ gap: 8 }}>
                  <T size={13} color={c.muted}>
                    {entry.note ||
                      (entry.kind === "SLIP"
                        ? "Slip logged"
                        : "Progress logged")}
                    {entry.units != null
                      ? ` · ${entry.units} ${s.unitLabel ?? ""}`
                      : ""}
                  </T>
                  {entry.canUndo && (
                    <Button
                      compact
                      kind="outline"
                      icon={RotateCcw}
                      label="Undo log"
                      disabled={a.busy}
                      onPress={() =>
                        a.run(async () => {
                          await a.mutate(
                            `/api/streaks/${id}/entries/${entry.id}`,
                            "DELETE",
                          );
                        })
                      }
                    />
                  )}
                </View>
              ))}
            </View>
          ))}
        </Card>
      </Section>
      {!!data.events.length && (
        <Section title="Milestones">
          <Card list>
            {data.events.map((event) => (
              <Row
                key={event.id}
                icon={Flame}
                title={`${event.count} days`}
                detail={event.kind
                  .toLowerCase()
                  .replace(/^./, (letter) => letter.toUpperCase())}
                onPress={() => go(`/posts/streak/${event.id}`)}
              />
            ))}
          </Card>
        </Section>
      )}
      {form === "edit" && <StreakForm streak={s} close={() => setForm(null)} />}
      {form === "log" && <LogForm streak={s} close={() => setForm(null)} />}
      {form === "pause" && (
        <Sheet title="Take a break" close={() => setForm(null)}>
          {[
            ["today", "Today"],
            ["week", "Rest of this week"],
            ["seven-days", "Seven days"],
            ["manual", "Until I resume"],
          ].map(([length, label]) => (
            <Button
              full
              key={length}
              kind="outline"
              label={label}
              disabled={a.busy}
              onPress={() => change({ action: "pause", length })}
            />
          ))}
          <Notice message={a.error} />
        </Sheet>
      )}
      {(form === "retire" || form === "delete") && (
        <Sheet
          title={
            form === "delete" ? "Delete this streak?" : "Retire this streak?"
          }
          close={() => setForm(null)}
        >
          <T color={c.muted}>
            {form === "delete"
              ? "The streak, logs, and milestones will be removed."
              : "Save the final count and stop tracking this habit."}
          </T>
          <Notice message={a.error} />
          <Button
            full
            label={form === "delete" ? "Delete streak" : "Retire streak"}
            kind="danger"
            disabled={a.busy}
            onPress={() =>
              a.run(async () => {
                await a.mutate(
                  `/api/streaks/${id}`,
                  form === "delete" ? "DELETE" : "PATCH",
                  form === "delete" ? undefined : { action: "retire" },
                );
                setForm(null);
                go("/streaks");
              })
            }
          />
        </Sheet>
      )}
    </>
  );
}
