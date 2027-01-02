import { Globe, HeartPulse, Moon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import {
  circleDisclosure,
  duration,
  mainSleep,
  type SleepAudience,
  type SleepBoard,
  type SleepSession,
  siteDisclosure,
  sleepDay,
  sleepTime,
  stageColor,
  stageLabel,
  stageTotals,
} from "../../../lib/sleep";
import { shiftDateKey } from "../../../lib/time";
import { sleepDevice } from "../../modules/pickle-sleep";
import { apiOrigin } from "../data/api";
import { useAction, useApp, useResource } from "../data/state";
import {
  Avatar,
  Button,
  Card,
  c,
  DateStepper,
  Empty,
  Loading,
  layout,
  Notice,
  Row,
  Sheet,
  T,
  Toggle,
  useTheme,
} from "../ui/kit";

const endpoint = "/api/sleep/board";
type Connection = {
  active: boolean;
  grant?: { token: string; connectionId: string };
};
type Choice = {
  audience: SleepAudience;
  action: "enable" | "disable" | "reconnect";
};

function Destinations({ data }: { data: SleepBoard }) {
  const [choice, choose] = useState<Choice>();
  const [device, setDevice] = useState<string | null>();
  const [refreshDisabled, setRefreshDisabled] = useState(false);
  const { run, mutate, busy, error } = useAction();
  const { viewerId, publishing, publisher, sharing, circleId, circleName } =
    data;
  useEffect(() => {
    let cancelled = false;
    const check = () => {
      void sleepDevice
        ?.connection(viewerId)
        .then((id) => {
          if (!cancelled) setDevice(id === data.connectionId ? id : null);
        })
        .catch(() => {
          if (!cancelled) setDevice(null);
        });
      void sleepDevice
        ?.backgroundRefreshDisabled?.()
        .then((disabled) => {
          if (!cancelled) setRefreshDisabled(disabled);
        })
        .catch(() => {});
    };
    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [viewerId, data.connectionId]);
  const site = choice?.audience === "website";
  const disabling = choice?.action === "disable";
  const reconnect = choice?.action === "reconnect";
  const active = sharing || publishing;
  const connect = () =>
    run(async () => {
      if (!choice) return;
      if (!disabling) {
        if (!sleepDevice) throw new Error("Connect from the iPhone app.");
        await sleepDevice.authorize();
      }
      const result = await mutate<Connection>(endpoint, "POST", {
        ...choice,
        viewerId,
        circleId: site ? undefined : circleId,
        consent: disabling ? undefined : "sleep-v1",
        connectionId: device ?? undefined,
      });
      if (result.grant) {
        const { token, connectionId } = result.grant;
        await sleepDevice?.start(viewerId, apiOrigin, token, connectionId);
        setDevice(connectionId);
      }
      if (!result.active) await sleepDevice?.disconnect(viewerId);
      choose(undefined);
    });
  const toggle = (audience: SleepAudience, enabled: boolean) => (
    <Toggle
      label={
        audience === "circle"
          ? `Share sleep with ${circleName}`
          : "Publish my sleep on zaydkrunz.com"
      }
      value={enabled}
      disabled={busy || (!enabled && (!sleepDevice || data.demo))}
      onValueChange={(on) =>
        choose({ audience, action: on ? "enable" : "disable" })
      }
    />
  );
  const mismatch =
    !!sleepDevice && device !== undefined && data.connectionId !== device;
  return (
    <>
      <Card
        title="Apple Health"
        detail={
          active
            ? !data.connected
              ? "Sync paused. Reconnect your iPhone."
              : data.importing
                ? "Importing sleep history…"
                : data.syncedAt
                  ? "Last sync " +
                    new Date(data.syncedAt).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "Waiting for your first sync."
            : sleepDevice
              ? "Choose where to share your full sleep history."
              : "Connect Apple Health in the iPhone app."
        }
      >
        {!!circleId && (
          <Row
            title={circleName}
            detail="All sleep history and stages"
            icon={HeartPulse}
            chevron={false}
            right={toggle("circle", sharing)}
          />
        )}
        {publisher && (
          <Row
            title="zaydkrunz.com/sleep"
            detail="Public · automatic updates"
            icon={Globe}
            chevron={false}
            right={toggle("website", publishing)}
          />
        )}
        {active && !!sleepDevice && (!data.connected || mismatch) && (
          <Button
            label={
              data.connected ? "Use this iPhone" : "Reconnect Apple Health"
            }
            onPress={() =>
              choose({
                audience: sharing ? "circle" : "website",
                action: "reconnect",
              })
            }
          />
        )}
        {active && refreshDisabled && !!device && (
          <T size={13}>
            Background App Refresh is off. Sleep updates may wait until you open
            Pickle Balls. Check Settings › General › Background App Refresh and
            Low Power Mode.
          </T>
        )}
        {active && data.connected && !!sleepDevice && !data.importing && (
          <T color={c.muted} size={12}>
            Missing nights? Check that Sleep is enabled for Pickle Balls in
            Apple Health. Updates may wait for your iPhone to unlock.
          </T>
        )}
      </Card>
      {choice && (
        <Sheet
          title={
            disabling
              ? "Stop sharing sleep?"
              : reconnect
                ? "Reconnect Apple Health?"
                : site
                  ? "Publish my sleep?"
                  : `Share with ${circleName}?`
          }
          dismissible={!busy}
          close={() => choose(undefined)}
        >
          <T>
            {disabling
              ? (site
                  ? "New visits to your public sleep log will no longer show your sleep."
                  : "Everyone in " +
                    circleName +
                    " will lose access to your full sleep log.") +
                " Your other destinations won’t change. If this is the last one, Pickle Balls deletes your synced copy. Apple Health keeps the original."
              : site
                ? siteDisclosure
                : circleDisclosure}
          </T>
          {!disabling && (
            <T color={c.muted}>
              Pickle Balls will read only Sleep from this iPhone and store the
              history on its server. This iPhone will supply updates to all your
              enabled destinations. You can switch each one off here anytime. If
              Health asks how far back to share, choose All Recorded Data and
              Future Data for your full history.
            </T>
          )}
          <Notice message={error} />
          <Button
            kind={disabling ? "danger" : "primary"}
            label={
              busy
                ? "Please wait…"
                : disabling
                  ? "Stop sharing"
                  : reconnect
                    ? "Connect this iPhone"
                    : site
                      ? "Publish automatically"
                      : `Share all sleep with ${circleName}`
            }
            disabled={busy}
            onPress={connect}
          />
          <Button
            label="Cancel"
            kind="plain"
            disabled={busy}
            onPress={() => choose(undefined)}
          />
        </Sheet>
      )}
    </>
  );
}

export function PersonalSleep() {
  const { data } = useResource<SleepBoard>(endpoint);
  return data?.publisher ? <Destinations data={data} /> : null;
}

function SessionChart({ session }: { session: SleepSession }) {
  const [pick, setPick] = useState<number>();
  const parts = stageTotals(session);
  const [width, setWidth] = useState(0);
  const span = session.end - session.start;
  const selected = pick === undefined ? null : session.segments[pick];
  const range = (s: { start: number; end: number }) =>
    sleepTime(s.start, session.timeZone) +
    " – " +
    sleepTime(s.end, session.timeZone);
  return (
    <View style={{ gap: 12 }}>
      <T color={c.muted} size={13}>
        {range(session)} · {session.timeZone.replaceAll("_", " ")}
      </T>
      <View style={layout.row}>
        <View style={{ width: 45 }}>
          {parts.map(({ stage }) => (
            <View key={stage} style={{ height: 29, justifyContent: "center" }}>
              <T size={12} color={c.muted}>
                {stageLabel[stage]}
              </T>
            </View>
          ))}
        </View>
        <Pressable
          accessibilityRole="image"
          accessibilityLabel="Sleep stages. Tap a segment for exact times."
          style={layout.flex}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            if (!width) return;
            const time =
              session.start + (span * e.nativeEvent.locationX) / width;
            const index = session.segments.findIndex(
              (s) => s.start <= time && s.end > time,
            );
            setPick(index < 0 || index === pick ? undefined : index);
          }}
        >
          <View pointerEvents="none">
            {parts.map(({ stage }) => (
              <View
                key={stage}
                style={{
                  height: 29,
                  borderBottomColor: c.line,
                  borderBottomWidth: 1,
                }}
              />
            ))}
            {session.segments.map((s, i) => (
              <View
                key={s.start}
                style={{
                  position: "absolute",
                  left: (((s.start - session.start) / span) * 100 +
                    "%") as `${number}%`,
                  width: (((s.end - s.start) / span) * 100 +
                    "%") as `${number}%`,
                  top: parts.findIndex((p) => p.stage === s.stage) * 29 + 5,
                  height: 19,
                  borderRadius: 4,
                  backgroundColor: stageColor[s.stage],
                  opacity: !selected || pick === i ? 1 : 0.4,
                }}
              />
            ))}
          </View>
        </Pressable>
      </View>
      {selected && (
        <T size={13} color={stageColor[selected.stage]}>
          {stageLabel[selected.stage]} · {range(selected)} ·{" "}
          {duration(selected.end - selected.start)}
        </T>
      )}
      <View style={layout.wrap}>
        {parts.map(({ stage, ms }) => (
          <T key={stage} size={13} color={stageColor[stage]}>
            {stageLabel[stage]} {duration(ms)}
          </T>
        ))}
      </View>
    </View>
  );
}

export function Sleep() {
  const { circle, cache } = useApp();
  const { accent } = useTheme();
  const [day, change] = useState("");
  const [member, select] = useState("");
  const path = `${endpoint}?day=${day}&member=${encodeURIComponent(member)}`;
  const { data, error } = useResource<SleepBoard>(path);
  if (!data)
    return error ? (
      <Empty
        title="Couldn’t open Sleep"
        detail={error}
        action={
          <Button
            label="Retry"
            onPress={() => cache.invalidatePath(endpoint)}
          />
        }
      />
    ) : (
      <Loading />
    );
  const person =
    data.members.find((p) => p.id === member) ??
    data.members.find((p) => p.id === data.viewerId) ??
    data.members[0];
  const night = person?.nights.find((n) => n.day === data.day);
  const mean = person?.nights.length
    ? person.nights.reduce((a, n) => a + n.asleep, 0) / person.nights.length
    : null;
  return (
    <>
      <Notice message={error} />
      <DateStepper value={data.day} latest={data.today} change={change} />
      {data.members.length ? (
        <Card title={circle?.name} list>
          {data.members.map((p) => {
            const log = p.nights.find((n) => n.day === data.day);
            const main = log && mainSleep(log);
            return (
              <Row
                key={p.id}
                left={<Avatar person={p} />}
                title={p.id === data.viewerId ? "You" : p.name}
                detail={
                  main
                    ? sleepTime(main.start, main.timeZone) +
                      " – " +
                      sleepTime(main.end, main.timeZone)
                    : "No sleep recorded"
                }
                right={
                  <T
                    color={p.id === person?.id ? accent : c.muted}
                    weight="600"
                  >
                    {log ? duration(log.asleep) : ""}
                  </T>
                }
                onPress={() => select(p.id)}
              />
            );
          })}
        </Card>
      ) : (
        <Empty
          icon={Moon}
          title="No shared nights yet"
          detail="When someone shares sleep, their times, naps and stages will appear here."
        />
      )}
      {person && (
        <Card
          title={person.id === data.viewerId ? "Your sleep" : person.name}
          detail={sleepDay(data.day)}
        >
          {night ? (
            <>
              <T weight="700" size={31}>
                {duration(night.asleep)}
              </T>
              {night.sessions.map((s) => (
                <SessionChart session={s} key={s.start} />
              ))}
            </>
          ) : (
            <T color={c.muted}>No sleep on this date.</T>
          )}
        </Card>
      )}
      <Destinations data={data} />
      {person && (
        <Card
          title="30-day history"
          detail={
            mean
              ? duration(mean) +
                " average over " +
                person.nights.length +
                " recorded days"
              : "No records in this window."
          }
        >
          <View style={layout.wrap}>
            <Button
              compact
              label="Earlier"
              onPress={() => change(shiftDateKey(data.day, -30))}
            />
            <Button
              compact
              label="Later"
              disabled={data.day >= data.today}
              onPress={() => {
                const next = shiftDateKey(data.day, 30);
                change(next < data.today ? next : "");
              }}
            />
            <Button compact label="Today" onPress={() => change("")} />
          </View>
          {person.nights.map((n) => (
            <Row
              key={n.day}
              title={sleepDay(n.day)}
              right={<T color={accent}>{duration(n.asleep)}</T>}
              onPress={() => change(n.day)}
            />
          ))}
        </Card>
      )}
    </>
  );
}
