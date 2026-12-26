import { Stack } from "expo-router";
import {
  Check,
  ChevronRight,
  Flame,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Users,
  X,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import type { SocialAuthor } from "../../../lib/social-types";
import {
  EVERY_DAY,
  formatStreakUnits,
  hundredthsToInput,
  type StreakHistoryDay,
  type StreakView,
  streakActions,
  streakAmountError,
  WEEKDAY_NAMES,
} from "../../../lib/streak-policy";
import { formatDayShort } from "../../../lib/time";
import { useAction, useApp, useResource } from "../data/state";
import { readAmount } from "../data/streaks";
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
    [days, setDays] = useState(streak?.weekdays ?? EVERY_DAY),
    [units, setUnits] = useState(hundredthsToInput(streak?.dailyUnits ?? null)),
    [unitLabel, setUnitLabel] = useState(streak?.unitLabel ?? ""),
    [cost, setCost] = useState(
      hundredthsToInput(streak?.dailyCostCents ?? null),
    );
  const quit = kind === "QUIT";
  return (
    <Sheet
      title={streak ? "Edit streak" : "Start a streak"}
      close={close}
      dismissible={!a.busy}
    >
      <Field
        label="Habit"
        placeholder={quit ? "No caffeine" : "Read every day"}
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
          <View style={{ gap: 6 }}>
            <Segmented
              value={visibility}
              onChange={setVisibility}
              options={[
                { value: "CIRCLE", label: "Your circle", icon: Users },
                { value: "PRIVATE", label: "Private", icon: Lock },
              ]}
            />
            <T size={13} color={c.muted}>
              {visibility === "CIRCLE"
                ? "Your circle sees the start and milestones in the feed."
                : "Only you can see this streak."}{" "}
              You can’t change visibility later.
            </T>
          </View>
        </>
      )}
      <View style={{ gap: 6 }}>
        <T size={13} weight="500" color={c.muted}>
          Schedule
        </T>
        <Days value={days} onChange={setDays} />
        <T size={13} color={!days.length ? c.danger : c.muted}>
          {!days.length
            ? "Choose at least one day."
            : streak
              ? "Schedule changes start tomorrow."
              : quit
                ? "Each scheduled day counts automatically unless you log a slip."
                : "Log on the selected days to keep your streak going."}
        </T>
      </View>
      <View style={[layout.wrap, { alignItems: "flex-end" }]}>
        <View style={[layout.flex, { flexBasis: 130 }]}>
          <Field
            label={quit ? "Daily amount (optional)" : "Usual amount (optional)"}
            placeholder={quit ? "3" : "10"}
            keyboardType="decimal-pad"
            value={units}
            onChangeText={setUnits}
          />
        </View>
        <View style={[layout.flex, { flexBasis: 120 }]}>
          <Field
            label="Unit (optional)"
            placeholder={quit ? "cups" : "pages"}
            maxLength={24}
            autoCapitalize="none"
            value={unitLabel}
            onChangeText={setUnitLabel}
          />
        </View>
      </View>
      {quit && (
        <Field
          label="Money saved per day ($, optional)"
          placeholder="5.00"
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
              dailyUnits: readAmount(units),
              unitLabel: unitLabel.trim() || null,
              dailyCostCents: quit ? readAmount(cost, true) : null,
              weekdays: days,
            };
            const issue = streakAmountError(details, kind);
            if (issue) throw new Error(issue);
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
  const { accent, soft } = useTheme();
  const { fontScale } = useWindowDimensions();
  const fills = {
    done: accent,
    missed: alpha(c.danger, 0.13),
    slipped: alpha(c.danger, 0.13),
    pending: soft,
    off: c.subtle,
  };
  return (
    <View style={[layout.row, { gap: 4 }]}>
      {streak.summary.week.map(({ day, state }) => {
        const date = new Date(`${day}T12:00:00Z`);
        const today = day === streak.summary.today;
        const done = state === "done";
        const failed = state === "slipped" || state === "missed";
        const label = done && streak.kind === "QUIT" ? "clean" : state;
        return (
          <View
            key={day}
            accessible
            accessibilityLabel={`${formatDayShort(day)}, ${label ?? "before this streak"}`}
            style={{ flex: 1, alignItems: "center", gap: 6 }}
          >
            <T
              size={13}
              weight={today ? "700" : "500"}
              color={today ? accent : c.muted}
            >
              {WEEKDAY_NAMES[date.getUTCDay()].slice(
                0,
                fontScale > 1.4 ? 1 : 2,
              )}
            </T>
            <View
              style={{
                alignItems: "center",
                justifyContent: "center",
                width: 32,
                height: 32,
                borderRadius: 16,
                borderWidth: state === "pending" ? 1.5 : 0,
                borderColor: accent,
                backgroundColor: state ? fills[state] : "transparent",
              }}
            >
              {done ? (
                <Check color={c.onAccent} size={16} strokeWidth={2.8} />
              ) : failed ? (
                <X color={c.danger} size={16} />
              ) : state === "off" ? (
                <Minus color={c.quiet} size={14} />
              ) : fontScale > 1.4 ? (
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: today ? accent : c.quiet,
                  }}
                />
              ) : (
                <T size={13} weight="600" color={today ? accent : c.quiet}>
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

function streakStatus(streak: StreakView) {
  const { today, todayState, week } = streak.summary;
  if (streak.status === "RETIRED") return "Retired";
  if (streak.break && streak.break.startDay <= today) return "On break";
  if (todayState === "off") return "Off today";
  if (todayState === "slipped") return "Slipped today";
  if (streak.kind === "QUIT") return "Quitting";
  if (todayState !== "done") return "Building";
  const logged = week.at(-1)?.units;
  return logged && streak.unitLabel
    ? `${formatStreakUnits(logged, streak.unitLabel)} today`
    : "Done today";
}

export function StreakCard({
  streak,
  link = true,
}: {
  streak: StreakView;
  link?: boolean;
}) {
  const [logging, setLogging] = useState(false);
  const { current, longest } = streak.summary;
  const canLog =
    link && streak.mine && streakActions(streak, streak.summary).needsLog;
  const status = streakStatus(streak);
  const body = (
    <>
      <View style={{ gap: 6 }}>
        <View style={layout.row}>
          <T weight="600" size={18} style={layout.flex}>
            {streak.title}
          </T>
          {link && <ChevronRight size={16} color={c.quiet} />}
        </View>
        <View style={layout.wrap}>
          <View style={[layout.row, { gap: 4 }]}>
            <Flame color={c.amber} size={18} fill={alpha(c.amber, 0.16)} />
            <T weight="700" color={c.amber} size={16}>
              {current} {current === 1 ? "day" : "days"}
            </T>
          </View>
          <T color={c.muted} size={13} style={{ flexShrink: 1 }}>
            Best {longest} · {status}
            {streak.visibility === "PRIVATE" ? " · Private" : ""}
          </T>
        </View>
      </View>
      {streak.status === "ACTIVE" && <Week streak={streak} />}
    </>
  );
  return (
    <Card>
      {link ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${streak.title}, ${current} day streak, best ${longest}, ${status}`}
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
          <View>
            <Button
              kind="primary"
              icon={Plus}
              compact
              label="New"
              onPress={() => setForm(true)}
            />
          </View>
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
                style={({ pressed }) => [
                  layout.row,
                  { minHeight: 44, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Avatar person={group.member} size={32} />
                <T size={16} weight="600" style={layout.flex}>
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
  const { circle } = useApp();
  const a = useAction();
  const { summary } = streak;
  const { logDays } = streakActions(streak, summary);
  const quit = streak.kind === "QUIT";
  const [day, setDay] = useState(logDays[0] ?? summary.today),
    [note, setNote] = useState(""),
    [units, setUnits] = useState(hundredthsToInput(streak.dailyUnits));
  const dayLabel = day === summary.today ? "Today" : "Yesterday";
  const entry = summary.week.find((item) => item.day === day);
  return (
    <Sheet title={streak.title} close={close} dismissible={!a.busy}>
      {quit ? (
        <T color={c.muted}>Logging a slip resets your streak from now.</T>
      ) : (
        <>
          {logDays.length > 1 && (
            <Segmented
              value={day}
              onChange={setDay}
              options={logDays.map((value) => ({
                value,
                label: value === summary.today ? "Today" : "Yesterday",
              }))}
            />
          )}
          {entry?.state === "done" && (
            <T color={c.muted}>
              {entry.units && streak.unitLabel
                ? `${dayLabel} so far · ${formatStreakUnits(entry.units, streak.unitLabel)}. New logs add to this total.`
                : `Already logged ${dayLabel.toLowerCase()}. You can add another entry.`}
            </T>
          )}
          {streak.unitLabel && (
            <Field
              label={`How many ${streak.unitLabel}?`}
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
        maxLength={280}
        value={note}
        onChangeText={setNote}
      />
      <Notice message={a.error} />
      <Button
        full
        kind={quit ? "danger" : "primary"}
        label={
          a.busy
            ? "Saving…"
            : quit
              ? "Log a slip now"
              : `Log ${dayLabel.toLowerCase()}`
        }
        disabled={a.busy || !circle || (!quit && !logDays.includes(day))}
        onPress={() =>
          a.run(async () => {
            const common = { timeZone: circle?.timeZone, note };
            await a.mutate(
              `/api/streaks/${streak.id}/entries`,
              "POST",
              quit
                ? { ...common, action: "slip" }
                : {
                    ...common,
                    action: "log",
                    day,
                    units: streak.unitLabel ? readAmount(units) : null,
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
  const { logDays, canSlip, needsLog } = streakActions(s, s.summary);
  // This sheet records a slip at the current time, never on an off day.
  const logNow = canSlip && s.summary.todayState !== "off";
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
          {(logDays.length > 0 || logNow) && (
            <Button
              full
              kind={logNow ? "secondary" : "primary"}
              label={
                logNow
                  ? "Log a slip"
                  : logDays[0] === s.summary.yesterday
                    ? "Log yesterday"
                    : s.summary.todayState === "done"
                      ? "Log more"
                      : "Log progress"
              }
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
      {!s.mine && s.visibility === "CIRCLE" && needsLog && (
        <Button
          full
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
          {!data.history.length && (
            <T color={c.muted} style={{ paddingVertical: 14 }}>
              No history yet.
            </T>
          )}
          {data.history.map((day) => (
            <View key={day.day} style={{ paddingVertical: 12, gap: 6 }}>
              <View style={[layout.wrap, { justifyContent: "space-between" }]}>
                <T weight="500">{formatDayShort(day.day)}</T>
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
                      ? ` · ${formatStreakUnits(entry.units, s.unitLabel)}`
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
                title={`${event.count} ${event.count === 1 ? "day" : "days"}`}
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
