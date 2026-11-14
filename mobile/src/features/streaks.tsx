import { Check, Flame, Lock, Plus, RotateCcw } from "lucide-react-native";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";
import type { SocialAuthor } from "../../../lib/social-types";
import type { StreakHistoryDay, StreakView } from "../../../lib/streak-policy";
import { useAction, useApp, useResource } from "../data/state";
import {
  Button,
  Card,
  c,
  Days,
  Field,
  go,
  Heading,
  Kicker,
  Loading,
  layout,
  Notice,
  Section,
  Sheet,
  T,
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
          <View style={layout.wrap}>
            <Button
              label="Build a habit"
              kind={kind === "BUILD" ? "primary" : "secondary"}
              onPress={() => setKind("BUILD")}
            />
            <Button
              label="Quit a habit"
              kind={kind === "QUIT" ? "primary" : "secondary"}
              onPress={() => setKind("QUIT")}
            />
          </View>
          <View style={layout.wrap}>
            <Button
              label="Share with circle"
              kind={visibility === "CIRCLE" ? "primary" : "secondary"}
              onPress={() => setVisibility("CIRCLE")}
            />
            <Button
              label="Private"
              icon={Lock}
              kind={visibility === "PRIVATE" ? "primary" : "secondary"}
              onPress={() => setVisibility("PRIVATE")}
            />
          </View>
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
export function StreakCard({ streak }: { streak: StreakView }) {
  return (
    <Card>
      <View style={layout.row}>
        <View style={layout.flex}>
          <Kicker color={c.amber}>
            {streak.kind === "BUILD" ? "Building" : "Quitting"}
            {streak.visibility === "PRIVATE" ? " · Private" : ""}
          </Kicker>
          <T size={22} weight="600" style={{ marginTop: 7 }}>
            {streak.title}
          </T>
        </View>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 16,
            backgroundColor: "#382f24",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Flame color={c.amber} size={22} />
        </View>
      </View>
      <View style={[layout.row, { alignItems: "baseline" }]}>
        <T size={42} weight="600">
          {streak.summary.current}
        </T>
        <T color={c.muted}>day streak</T>
        <View style={layout.flex} />
        <T size={12} color={c.muted}>
          Best {streak.summary.longest}
        </T>
      </View>
      <View style={{ flexDirection: "row", gap: 7 }}>
        {streak.summary.week.map((day) => (
          <View key={day.day} style={{ flex: 1, gap: 5, alignItems: "center" }}>
            <View
              style={{
                height: 30,
                alignSelf: "stretch",
                borderRadius: 8,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor:
                  day.state === "done"
                    ? c.amber
                    : day.state === "slipped" || day.state === "missed"
                      ? "#53303a"
                      : c.raised,
              }}
            >
              {day.state === "done" && <Check color="#342314" size={16} />}
            </View>
            <T size={10} color={c.muted}>
              {new Date(`${day.day}T12:00:00Z`).toLocaleDateString("en-US", {
                weekday: "narrow",
                timeZone: "UTC",
              })}
            </T>
          </View>
        ))}
      </View>
      <Button
        label={
          streak.mine
            ? "Open streak"
            : `View ${streak.owner.name.split(" ")[0]}'s streak`
        }
        compact
        onPress={() => go(`/streaks/${streak.id}`)}
      />
    </Card>
  );
}
export function Streaks({ memberId }: { memberId?: string }) {
  const { width } = useWindowDimensions();
  const columns = width >= 1100;
  const path = memberId
    ? `/api/mobile/member-streaks?id=${memberId}`
    : "/api/mobile/streaks";
  const { data, error } = useResource<{
    mine?: StreakView[];
    circle?: { member: SocialAuthor; streaks: StreakView[] }[];
    active?: StreakView[];
    retired?: StreakView[];
  }>(path);
  const [form, setForm] = useState(false);
  return (
    <>
      <Heading
        title="Streaks"
        detail="Small promises. Kept daily."
        action={
          !memberId ? (
            <Button
              icon={Plus}
              label="New streak"
              kind="primary"
              onPress={() => setForm(true)}
            />
          ) : undefined
        }
      />
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <View
            style={{
              flexDirection: columns ? "row" : "column",
              flexWrap: "wrap",
              gap: 20,
            }}
          >
            {(data.mine ?? data.active ?? []).map((streak) => (
              <View key={streak.id} style={{ width: columns ? "48%" : "100%" }}>
                <StreakCard streak={streak} />
              </View>
            ))}
          </View>
          {!data.mine?.length && !data.active?.length && (
            <Card>
              <T>No active streaks yet.</T>
            </Card>
          )}
          {data.circle?.map((group) => (
            <Section key={group.member.id} title={group.member.name}>
              {group.streaks.map((streak) => (
                <StreakCard key={streak.id} streak={streak} />
              ))}
            </Section>
          ))}
          {!!data.retired?.length && (
            <Section title="Retired">
              {data.retired.map((streak) => (
                <StreakCard key={streak.id} streak={streak} />
              ))}
            </Section>
          )}
        </>
      )}
      {form && <StreakForm close={() => setForm(false)} />}
    </>
  );
}
function LogForm({ streak, close }: { streak: StreakView; close: () => void }) {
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
          <View style={layout.wrap}>
            {[streak.summary.yesterday, streak.summary.today].map((value) => (
              <Button
                key={value}
                label={value === streak.summary.today ? "Today" : "Yesterday"}
                kind={day === value ? "primary" : "secondary"}
                onPress={() => setDay(value)}
              />
            ))}
          </View>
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
      <StreakCard streak={s} />
      <Notice message={a.error} />
      {s.mine && s.status === "ACTIVE" && (
        <View style={layout.wrap}>
          <Button
            kind="primary"
            label={s.kind === "QUIT" ? "Log a slip" : "Log progress"}
            onPress={() => setForm("log")}
          />
          <Button label="Edit" onPress={() => setForm("edit")} />
          <Button
            label={s.break ? "Resume" : "Take a break"}
            onPress={() =>
              s.break ? change({ action: "resume" }) : setForm("pause")
            }
          />
          <Button label="Retire" onPress={() => setForm("retire")} />
          <Button
            kind="danger"
            label="Delete"
            onPress={() => setForm("delete")}
          />
        </View>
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
        {data.history.map((day) => (
          <Card key={day.day}>
            <View style={layout.row}>
              <T weight="600">{day.day}</T>
              <T color={c.muted}>{day.state}</T>
            </View>
            {day.entries.map((entry) => (
              <View key={entry.id} style={{ gap: 8 }}>
                <T>
                  {entry.note ||
                    (entry.kind === "SLIP" ? "Slip logged" : "Progress logged")}
                  {entry.units != null
                    ? ` · ${entry.units} ${s.unitLabel ?? ""}`
                    : ""}
                </T>
                {entry.canUndo && (
                  <Button
                    compact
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
          </Card>
        ))}
      </Section>
      {!!data.events.length && (
        <Section title="Milestones">
          {data.events.map((event) => (
            <Button
              key={event.id}
              label={`${event.kind.toLowerCase()} · ${event.count} days`}
              onPress={() => go(`/posts/streak/${event.id}`)}
            />
          ))}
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
              key={length}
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
          <T>
            {form === "delete"
              ? "The streak, logs, and milestones will be removed."
              : "Save the final count and stop tracking this habit."}
          </T>
          <Notice message={a.error} />
          <Button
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
