import { LinearGradient } from "expo-linear-gradient";
import {
  Film,
  FlipHorizontal2,
  Lock,
  LockOpen,
  type LucideIcon,
  Moon,
  Pause,
  Play,
  Settings2,
  Sun,
  Video,
  X,
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  Vibration,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type Camera,
  type PreviewInfo,
  previewView,
  Timelapse,
} from "../../modules/pickle-timelapse";
import {
  CameraSession,
  type CameraState,
  captureControls,
} from "../data/camera-session";
import { clock, shouldDim, startingSpec, viewfinder } from "../data/capture";
import { useApp } from "../data/state";
import {
  type CaptureDensity,
  defaultRecorderPrefs,
  defaultSpec,
  deleteTimelapse,
  densityInterval,
  framesPerStage,
  loadPrefs,
  newSession,
  type RecorderPrefs,
  saveDraft,
  saveMeta,
  savePrefs,
} from "../data/timelapses";
import {
  Button,
  Card,
  c,
  Empty,
  Field,
  layout,
  Notice,
  Row,
  Segmented,
  Sheet,
  T,
  Toggle,
  useAccent,
} from "../ui/kit";

const Preview = Timelapse ? previewView() : null;
const ink = "#ffffff";
const red = "#ff453a";

export function Recorder({
  initialFocus = "",
  taskId,
  onExit,
  onLibrary,
}: {
  initialFocus?: string;
  taskId?: string;
  onExit: (id?: string) => void;
  onLibrary: () => void;
}) {
  const { circle } = useApp();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [bounds, setBounds] = useState({
    width: window.width,
    height: window.height,
  });
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [prefs, setPrefs] = useState(defaultRecorderPrefs);
  const [spec, setSpec] = useState(defaultSpec);
  const [focus, setFocus] = useState(initialFocus);
  const [denied, setDenied] = useState(false);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [info, setInfo] = useState<PreviewInfo>();
  const [state, setState] = useState<CameraState>({
    command: "opening",
    status: null,
  });
  const [settings, setSettings] = useState(false);
  const [dimmed, setDimmed] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [goalReached, setGoalReached] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const session = useRef<CameraSession | null>(null);
  const lastTouch = useRef(Date.now());
  const exited = useRef(false);
  const { status, command } = state;
  const { running, paused, canStart, canPause, canSave } =
    captureControls(state);
  const active = status?.activeSeconds ?? 0;
  const draft = useMemo(
    () => ({
      spec: { ...spec, focus: focus.trim(), circle: circle?.name ?? "" },
      taskId,
      circleId: circle?.id,
    }),
    [spec, focus, circle?.id, circle?.name, taskId],
  );

  const wake = useCallback(() => {
    lastTouch.current = Date.now();
    setDimmed(false);
  }, []);

  useEffect(() => {
    const native = Timelapse;
    if (!native) return;
    let live = true;
    const current = new CameraSession(native, setState, setError);
    session.current = current;
    const subscription = native.addListener("onStatus", current.receive);
    setDenied(false);
    setError("");
    if (attempt) setInfo(undefined);
    current.open(async () => {
      const saved = await loadPrefs();
      if (!live) return;
      setPrefs(saved.recorder);
      setSpec(saved.spec);
      const granted = await native.requestPermission();
      if (!live) return;
      if (!granted) return setDenied(true);
      const list = native.getCameras();
      setCameras(list);
      const preferred = list.find(
        (item) => item.id === saved.recorder.cameraId,
      );
      const next = await native.startPreview(preferred?.id ?? null);
      if (!live) return;
      setInfo(next);
      native.setLocks(saved.recorder.lockExposure, false);
    });
    return () => {
      live = false;
      session.current = null;
      subscription.remove();
      native.setDimmed(false);
      current.release();
    };
  }, [attempt]);

  useEffect(() => {
    if (!running || !session.current?.activeId) return;
    try {
      saveDraft(session.current.activeId, draft);
    } catch {
      setError("Couldn't update this recording's recovery copy.");
    }
  }, [draft, running]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      wake();
      if (state === "active" && denied) setAttempt((n) => n + 1);
    });
    return () => sub.remove();
  }, [denied, wake]);

  const canDim =
    shouldDim(status) && !settings && !command && !confirming && !error;
  useEffect(() => {
    wake();
    if (!canDim || !prefs.dim) return;
    const timer = setInterval(() => {
      if (
        Date.now() - lastTouch.current >= 15000 &&
        AppState.currentState === "active"
      )
        setDimmed(true);
    }, 1000);
    return () => clearInterval(timer);
  }, [canDim, prefs.dim, wake]);
  useEffect(() => {
    Timelapse?.setDimmed(dimmed);
  }, [dimmed]);

  const leave = useCallback(
    (id?: string) => {
      if (exited.current || (!session.current && Timelapse)) return;
      exited.current = true;
      setLeaving(true);
      onExit(id);
    },
    [onExit],
  );

  const save = useCallback(() => {
    wake();
    session.current?.save((id, summary) => {
      saveMeta({
        ...draft,
        spec: startingSpec(draft.spec, summary.frames),
        id,
        summary,
        createdAt: summary.startedAt,
      });
      leave(id);
    });
  }, [draft, leave, wake]);

  useEffect(() => {
    if (
      !canSave ||
      settings ||
      confirming ||
      !prefs.goalMinutes ||
      goalReached ||
      active < prefs.goalMinutes * 60
    )
      return;
    setGoalReached(true);
    Vibration.vibrate([0, 300, 150, 300]);
    wake();
    if (prefs.stopAtGoal) save();
  }, [
    active,
    canSave,
    goalReached,
    prefs.goalMinutes,
    prefs.stopAtGoal,
    save,
    wake,
    settings,
    confirming,
  ]);

  const start = () => {
    if (exited.current || !info) return;
    setError("");
    setGoalReached(false);
    wake();
    session.current?.start(
      () => {
        const next = newSession();
        saveDraft(next.id, draft);
        return next;
      },
      densityInterval[prefs.density],
      framesPerStage,
    );
  };

  const close = () => {
    const current = session.current;
    if (!current?.activeId) return leave();
    if (current.state.command || confirming) return;
    setConfirming(true);
    Alert.alert(
      "End recording?",
      canSave
        ? "Keep this timelapse or discard it."
        : "Two frames are needed to save a timelapse.",
      [
        {
          text: paused ? "Stay paused" : "Keep recording",
          style: "cancel",
          onPress: () => setConfirming(false),
        },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => {
            setConfirming(false);
            current.discard((id) => {
              deleteTimelapse(id);
              leave();
            });
          },
        },
        ...(canSave
          ? [
              {
                text: "Save",
                onPress: () => {
                  setConfirming(false);
                  save();
                },
              },
            ]
          : []),
      ],
    );
  };
  const changePrefs = (patch: Partial<RecorderPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    void savePrefs({ recorder: next }).catch(() =>
      setError("Couldn't save camera preferences."),
    );
  };
  const switchCamera = (camera: Camera) => {
    const native = Timelapse;
    if (!native || info?.cameraId === camera.id) return;
    setError("");
    session.current?.switch(async () => {
      const next = await native.startPreview(camera.id);
      setInfo(next);
      native.setLocks(prefs.lockExposure, false);
      changePrefs({ cameraId: camera.id });
    });
  };
  const lock = (lockExposure: boolean) => {
    Timelapse?.setLocks(lockExposure, false);
    changePrefs({ lockExposure });
  };
  const landscape = bounds.width > bounds.height;
  const camera = cameras.find((item) => item.id === info?.cameraId);
  const flip =
    cameras.find(
      (item) => item.position !== camera?.position && item.label === "Wide",
    ) ?? cameras.find((item) => item.position !== camera?.position);
  const zooms = camera
    ? [1, 1.5, 2, 3].filter(
        (value) => value >= camera.minZoom && value <= camera.maxZoom,
      )
    : [];
  const busy = !!command || leaving;
  const waiting = running && (status?.frames ?? 0) < 2 && !status?.error;
  const saving = command === "saving" || (leaving && running);
  const locked = prefs.lockExposure;
  const banner =
    error ||
    status?.error ||
    (status?.interrupted
      ? "Camera interrupted. Waiting to resume."
      : goalReached
        ? "Goal reached"
        : "");
  const shutterLabel = saving
    ? "Saving…"
    : command === "discarding"
      ? "Discarding…"
      : command === "starting" || waiting
        ? "Starting…"
        : status?.error && !canSave
          ? "Stopped"
          : running
            ? "Finish"
            : "Record";
  const safe = {
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    paddingLeft: insets.left,
    paddingRight: insets.right,
  };

  if (!Timelapse || !Preview || denied || (!info && error))
    return (
      <View style={[styles.root, safe]}>
        <Tool icon={X} label="Close" onPress={close} />
        <View style={{ flex: 1, padding: 20, justifyContent: "center" }}>
          {!Timelapse || !Preview ? (
            <Empty
              icon={Video}
              title="Timelapses need the iOS app"
              detail="Open Pickle Balls on your iPhone or iPad to record."
            />
          ) : denied ? (
            <Empty
              icon={Video}
              title="Camera access is off"
              detail="Allow camera access in Settings to record a timelapse."
              action={
                <Button
                  kind="primary"
                  label="Open Settings"
                  onPress={() => void Linking.openSettings()}
                />
              }
            />
          ) : (
            <Empty
              icon={Video}
              title="Couldn't start the camera"
              detail={error}
              action={
                <Button
                  kind="primary"
                  label="Try again"
                  onPress={() => setAttempt((n) => n + 1)}
                />
              }
            />
          )}
        </View>
      </View>
    );

  const previewSize = viewfinder(area.width, area.height, 9 / 16, landscape);
  const goal = prefs.goalMinutes * 60;
  const timer = status?.interrupted
    ? "Interrupted"
    : paused
      ? "Paused"
      : "Recording";
  const controls = (
    <View
      style={[
        styles.controls,
        landscape
          ? { height: "100%", width: 116, flexDirection: "column" }
          : { width: "100%", height: 112, maxWidth: 440 },
      ]}
    >
      {running ? (
        <Tool
          icon={Moon}
          caption="Dim"
          label="Dim screen"
          disabled={busy || !canDim}
          onPress={() => setDimmed(true)}
        />
      ) : (
        <Tool
          icon={Film}
          label="Your timelapses"
          caption="Library"
          disabled={busy}
          onPress={() => {
            if (exited.current) return;
            exited.current = true;
            onLibrary();
          }}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={running ? "Stop and save" : "Start recording"}
        accessibilityState={{
          disabled: busy || (running ? !canSave : !canStart),
        }}
        disabled={busy || (running ? !canSave : !canStart)}
        onPress={running ? save : start}
        style={({ pressed }) => [
          styles.shutter,
          { opacity: pressed ? 0.68 : 1 },
        ]}
      >
        <View style={styles.ring}>
          {busy || waiting ? (
            <ActivityIndicator color={ink} />
          ) : (
            <View style={[styles.record, running && styles.stop]} />
          )}
        </View>
        <T size={13} weight="600">
          {shutterLabel}
        </T>
      </Pressable>
      {running ? (
        <Tool
          icon={paused ? Play : Pause}
          caption={paused ? "Resume" : "Pause"}
          disabled={!canPause || leaving}
          onPress={() => session.current?.pause(!paused)}
        />
      ) : flip ? (
        <Tool
          icon={FlipHorizontal2}
          label="Flip camera"
          caption="Flip"
          disabled={!canStart}
          onPress={() => switchCamera(flip)}
        />
      ) : (
        <Tool
          icon={locked ? Lock : LockOpen}
          label={locked ? "Unlock exposure" : "Lock exposure"}
          caption="Exposure"
          active={locked}
          disabled={!canStart}
          onPress={() => lock(!locked)}
        />
      )}
    </View>
  );
  return (
    <View
      style={[
        styles.root,
        { paddingBottom: insets.bottom },
        landscape && {
          flexDirection: "row",
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
      onLayout={(event) => setBounds(event.nativeEvent.layout)}
      onTouchStart={dimmed ? undefined : wake}
    >
      <View
        style={styles.stage}
        onLayout={(event) => setArea(event.nativeEvent.layout)}
      >
        <FocusSurface
          size={previewSize}
          enabled={!!info && !busy && !status?.interrupted}
          onError={() => setError("Couldn't adjust focus.")}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["#0009", "transparent"]}
          style={[styles.fade, { top: 0, height: insets.top + 112 }]}
        />
        <View style={[styles.header, { top: insets.top + 8 }]}>
          <Tool
            icon={X}
            label="Close"
            disabled={busy && command !== "opening"}
            onPress={close}
          />
          <View style={styles.heading} pointerEvents="none">
            {running ? (
              <>
                <View style={[layout.row, { gap: 7 }]}>
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor:
                          paused || status?.interrupted ? c.amber : red,
                      },
                    ]}
                  />
                  <Text style={styles.timer}>{clock(active)}</Text>
                </View>
                <T weight="500" size={13} lines={1}>
                  {timer}
                  {goal ? ` · ${clock(goal)} goal` : ""}
                </T>
                {goal > 0 && (
                  <View style={styles.track}>
                    <View
                      style={{
                        width: `${Math.min(100, (100 * active) / goal)}%`,
                        height: 3,
                        backgroundColor: ink,
                      }}
                    />
                  </View>
                )}
              </>
            ) : (
              <>
                <T size={17} weight="600">
                  Timelapse
                </T>
                {!!goal && <T size={13}>{clock(goal)} goal</T>}
              </>
            )}
          </View>
          <Tool
            icon={Settings2}
            label="Session settings"
            disabled={!info || busy}
            onPress={() => setSettings(true)}
          />
        </View>
        {!info && (
          <ActivityIndicator color={ink} style={StyleSheet.absoluteFill} />
        )}
        <LinearGradient
          pointerEvents="none"
          colors={["transparent", "#000a"]}
          style={[styles.fade, { bottom: 0, height: 130 }]}
        />
        <View style={styles.footer} pointerEvents="box-none">
          {banner ? (
            <T size={14} weight="600" style={styles.banner}>
              {banner}
            </T>
          ) : (
            !!focus.trim() && (
              <T size={16} weight="600" lines={1}>
                {focus.trim()}
              </T>
            )
          )}
          {!running && zooms.length > 1 && (
            <View style={styles.zoom}>
              {zooms.map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={`Zoom ${value}×`}
                  disabled={!info || busy}
                  style={styles.zoomItem}
                  onPress={() => {
                    if (!info) return;
                    Timelapse?.setZoom(value);
                    setInfo({ ...info, zoom: value });
                  }}
                >
                  <T
                    size={14}
                    weight="600"
                    color={
                      Math.abs((info?.zoom ?? 1) - value) < 0.05 ? c.amber : ink
                    }
                  >
                    {value}×
                  </T>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </View>
      {controls}
      {dimmed && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Wake screen"
          onPress={wake}
          style={[StyleSheet.absoluteFill, styles.sleep]}
        >
          <Sun color={c.quiet} size={22} />
          <Text style={[styles.timer, { fontSize: 42, color: c.quiet }]}>
            {clock(active)}
          </Text>
          <T color={c.quiet}>Recording · Tap to wake</T>
        </Pressable>
      )}
      {settings && (
        <Sheet
          title="Session settings"
          close={() => {
            wake();
            setSettings(false);
          }}
        >
          <Notice message={error} />
          <Field
            label="What are you working on?"
            placeholder="Homework"
            maxLength={60}
            value={focus}
            onChangeText={setFocus}
          />
          {!running && cameras.length > 1 && (
            <View style={{ gap: 8 }}>
              <T weight="600">Camera</T>
              <View style={layout.wrap}>
                {cameras.map((item) => (
                  <Button
                    key={item.id}
                    disabled={busy}
                    label={item.label}
                    selected={item.id === info?.cameraId}
                    onPress={() => switchCamera(item)}
                  />
                ))}
              </View>
            </View>
          )}
          {!running && (
            <View style={{ gap: 8 }}>
              <T weight="600">Capture detail</T>
              <Segmented<CaptureDensity>
                value={prefs.density}
                onChange={(density) => changePrefs({ density })}
                options={[
                  { value: "detailed", label: "Detailed" },
                  { value: "standard", label: "Standard" },
                  { value: "light", label: "Light" },
                ]}
              />
              <T size={13} color={c.muted}>
                Starts at {1 / densityInterval[prefs.density]}{" "}
                {prefs.density === "light" ? "frame" : "frames"} per second. An
                hour takes about{" "}
                {prefs.density === "light"
                  ? "250"
                  : prefs.density === "detailed"
                    ? "500"
                    : "400"}{" "}
                MB.
              </T>
            </View>
          )}
          <View style={{ gap: 8 }}>
            <T size={13} weight="600">
              Goal
            </T>
            <Segmented
              value={String(prefs.goalMinutes)}
              onChange={(value) => {
                setGoalReached(false);
                changePrefs({ goalMinutes: Number(value) });
              }}
              options={[
                { value: "0", label: "Off" },
                { value: "25", label: "25m" },
                { value: "50", label: "50m" },
                { value: "90", label: "90m" },
                { value: "120", label: "2h" },
              ]}
            />
          </View>
          <Card list>
            <Row
              title="Stop at goal"
              detail="Otherwise your phone buzzes and keeps recording."
              right={
                <Toggle
                  label="Stop at goal"
                  value={prefs.stopAtGoal}
                  disabled={!prefs.goalMinutes}
                  onValueChange={(stopAtGoal) => changePrefs({ stopAtGoal })}
                />
              }
            />
            <Row
              title="Dim the screen"
              detail="Goes dark after 15 seconds untouched. Tap to wake."
              right={
                <Toggle
                  label="Dim the screen"
                  value={prefs.dim}
                  onValueChange={(dim) => changePrefs({ dim })}
                />
              }
            />
            <Row
              title="Lock exposure"
              detail="Keeps brightness and color steady so the video doesn't flicker."
              right={
                <Toggle
                  label="Lock exposure"
                  value={prefs.lockExposure}
                  onValueChange={lock}
                />
              }
            />
          </Card>
          <T size={12} color={c.muted}>
            Keep Pickle Balls open while recording. If you switch apps, the
            session pauses and picks up when you come back.
          </T>
        </Sheet>
      )}
    </View>
  );
}

function FocusSurface({
  size,
  enabled,
  onError,
}: {
  size: { width: number; height: number };
  enabled: boolean;
  onError: () => void;
}) {
  const [point, setPoint] = useState<{ x: number; y: number }>();
  useEffect(() => {
    if (!point) return;
    const timer = setTimeout(() => setPoint(undefined), 850);
    return () => clearTimeout(timer);
  }, [point]);
  if (!Preview || !size.width) return null;
  return (
    <View style={[size, { overflow: "hidden" }]}>
      <Preview pointerEvents="none" style={StyleSheet.absoluteFill} />
      <Pressable
        accessibilityLabel="Focus here"
        disabled={!enabled}
        style={StyleSheet.absoluteFill}
        onPress={({ nativeEvent: { locationX: x, locationY: y } }) => {
          if (x < 0 || x > size.width || y < 0 || y > size.height) return;
          setPoint({ x, y });
          void Timelapse?.focusAt(x / size.width, y / size.height).catch(
            onError,
          );
        }}
      >
        {point && (
          <View
            pointerEvents="none"
            style={[styles.reticle, { left: point.x - 27, top: point.y - 27 }]}
          />
        )}
      </Pressable>
    </View>
  );
}

function Tool({
  icon: Icon,
  label,
  caption,
  onPress,
  active,
  disabled,
}: {
  icon: LucideIcon;
  label?: string;
  caption?: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  const accent = useAccent();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? caption}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tool,
        caption ? { width: 88, height: 90 } : null,
        { opacity: disabled ? 0.45 : pressed ? 0.65 : 1 },
      ]}
    >
      <View
        style={[
          styles.toolIcon,
          caption ? { backgroundColor: "#232228" } : null,
        ]}
      >
        <Icon color={active ? accent : ink} size={22} />
      </View>
      {caption && (
        <T weight="500" size={13}>
          {caption}
        </T>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", backgroundColor: "#050507" },
  stage: {
    flex: 1,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  fade: { position: "absolute", left: 0, right: 0 },
  header: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  heading: { flex: 1, alignItems: "center", gap: 1 },
  timer: {
    fontSize: 24,
    letterSpacing: -0.5,
    fontVariant: ["tabular-nums"],
    fontWeight: "600",
    color: ink,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  track: {
    width: 124,
    height: 3,
    backgroundColor: "#fff4",
    marginTop: 6,
    borderRadius: 2,
    overflow: "hidden",
  },
  footer: {
    position: "absolute",
    left: 18,
    right: 18,
    bottom: 16,
    alignItems: "center",
    gap: 12,
  },
  banner: {
    backgroundColor: "#100f15d9",
    textAlign: "center",
    padding: 10,
    borderRadius: 12,
    overflow: "hidden",
  },
  zoom: {
    flexDirection: "row",
    borderRadius: 24,
    backgroundColor: "#09090b88",
    paddingHorizontal: 4,
  },
  zoomItem: {
    width: 46,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  reticle: {
    position: "absolute",
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1.8,
    borderColor: "#ffdc6d",
  },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
  },
  tool: { alignItems: "center", justifyContent: "center", gap: 6 },
  toolIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#0006",
    alignItems: "center",
    justifyContent: "center",
  },
  shutter: { width: 98, alignItems: "center", gap: 5 },
  ring: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: ink,
    alignItems: "center",
    justifyContent: "center",
  },
  record: { width: 58, height: 58, borderRadius: 29, backgroundColor: red },
  stop: { width: 29, height: 29, borderRadius: 7 },
  sleep: {
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
});
