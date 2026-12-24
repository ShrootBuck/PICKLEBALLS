import { router } from "expo-router";
import {
  Film,
  Lock,
  Moon,
  Pause,
  Play,
  Settings2,
  Trash2,
  Video,
  X,
} from "lucide-react-native";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Pressable,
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
  type RecorderStatus,
  Timelapse,
} from "../../modules/pickle-timelapse";
import { shouldDim, viewfinder } from "../data/capture";
import { useApp } from "../data/state";
import {
  type CaptureDensity,
  defaultRecorderPrefs,
  defaultSpec,
  deleteTimelapse,
  densityInterval,
  type EditSpec,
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
  Row,
  Segmented,
  Sheet,
  T,
  Toggle,
  useAccent,
} from "../ui/kit";

const message = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

/** 0:42, 12:05 or 1:02:03. */
function clock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function every(interval: number) {
  return interval < 1
    ? `${Math.round(1 / interval)} frames a second`
    : interval === 1
      ? "a frame every second"
      : `a frame every ${interval % 1 ? interval.toFixed(1) : interval} seconds`;
}

type Session = { id: string; started: Promise<void> };

export function Recorder({
  initialFocus = "",
  taskId,
  onExit,
}: {
  initialFocus?: string;
  taskId?: string;
  /** In a composer, return to the attachment list without losing the draft. */
  onExit?: (saved?: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { circle } = useApp();
  const [prefs, setPrefs] = useState(defaultRecorderPrefs);
  const [spec, setSpec] = useState(defaultSpec);
  const [permission, setPermission] = useState<boolean | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [info, setInfo] = useState<PreviewInfo | null>(null);
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [focus, setFocus] = useState(initialFocus);
  const [settings, setSettings] = useState(false);
  const [dimmed, setDimmed] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [goalReached, setGoalReached] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const session = useRef<Session | null>(null);
  const locked = useRef(false);
  const live = useRef(false);
  const lastTouch = useRef(Date.now());
  const Preview = useMemo(() => (Timelapse ? previewView() : null), []);
  const recording = status?.state === "recording" || status?.state === "paused";
  const paused = status?.state === "paused";
  const active = status?.activeSeconds ?? 0;
  const canFinish = (status?.frames ?? 0) >= 2 || !!status?.error;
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
  const changePrefs = (patch: Partial<RecorderPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    void savePrefs({ recorder: next }).catch(() =>
      setError("Couldn't save camera preferences."),
    );
  };

  useEffect(() => {
    const native = Timelapse;
    if (!native) return;
    let mounted = true;
    live.current = true;
    if (attempt > 0) setPermission(null);
    setInfo(null);
    setError("");
    const subscription = native.addListener("onStatus", (next) => {
      if (mounted) setStatus(next);
    });
    async function openCamera() {
      if (!native) return;
      try {
        const saved = await loadPrefs();
        if (!mounted) return;
        setPrefs(saved.recorder);
        setSpec(saved.spec);
        const granted = await native.requestPermission();
        if (!mounted) return;
        setPermission(granted);
        if (!granted) return;
        const list = native.getCameras();
        setCameras(list);
        const preferred =
          list.find((item) => item.id === saved.recorder.cameraId)?.id ?? null;
        const next = await native.startPreview(preferred);
        if (!mounted) return;
        setInfo(next);
        native.setLocks(saved.recorder.lockExposure, false);
      } catch (e) {
        if (mounted) setError(message(e, "The camera couldn't start."));
      }
    }
    void openCamera();
    return () => {
      mounted = false;
      live.current = false;
      subscription.remove();
      native.setDimmed(false);
      // Unexpected navigation must not discard the master. The library can
      // reconstruct its metadata from the saved draft and finished timeline.
      const pending = session.current;
      session.current = null;
      if (pending) {
        void pending.started
          .then(() => native.stopRecording())
          .catch(() => {})
          .finally(() => native.stopPreview());
      } else native.stopPreview();
    };
  }, [attempt]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      wake();
      if (state === "active" && permission === false)
        setAttempt((value) => value + 1);
    });
    return () => sub.remove();
  }, [permission, wake]);

  const dimAllowed = prefs.dim && shouldDim(status) && !settings && !busy;
  useEffect(() => {
    if (!dimAllowed) {
      wake();
      return;
    }
    const timer = setInterval(() => {
      if (
        Date.now() - lastTouch.current > 15000 &&
        AppState.currentState === "active"
      )
        setDimmed(true);
    }, 1000);
    return () => clearInterval(timer);
  }, [dimAllowed, wake]);
  useEffect(() => {
    Timelapse?.setDimmed(dimmed);
  }, [dimmed]);

  const start = async () => {
    if (
      !Timelapse ||
      !info ||
      session.current ||
      locked.current ||
      status?.interrupted
    )
      return;
    locked.current = true;
    setBusy(true);
    setError("");
    setGoalReached(false);
    wake();
    try {
      const next = newSession();
      saveDraft(next.id, draft);
      const started = Timelapse.startRecording(
        next.uri,
        densityInterval[prefs.density],
        framesPerStage,
      );
      session.current = { id: next.id, started };
      await started;
    } catch (e) {
      session.current = null;
      setError(message(e, "Recording couldn't start."));
    } finally {
      setBusy(false);
      locked.current = false;
    }
  };

  const stop = useCallback(async () => {
    const current = session.current;
    if (!Timelapse || !current || locked.current || !canFinish) return;
    locked.current = true;
    session.current = null;
    setSaving(true);
    setBusy(true);
    wake();
    try {
      const summary = await Timelapse.stopRecording();
      saveMeta({
        id: current.id,
        createdAt: summary.startedAt,
        summary,
        ...draft,
      });
      if (live.current) {
        if (onExit) onExit(true);
        else router.replace(`/timelapse/edit/${current.id}` as never);
      }
    } catch (e) {
      // Keep any recoverable timeline even if the metadata write failed.
      setError(
        message(e, "Couldn't finish saving. Check your timelapse library."),
      );
    } finally {
      locked.current = false;
      setBusy(false);
      setSaving(false);
    }
  }, [canFinish, draft, onExit, wake]);

  useEffect(() => {
    if (
      !recording ||
      !prefs.goalMinutes ||
      goalReached ||
      active < prefs.goalMinutes * 60 ||
      busy
    )
      return;
    setGoalReached(true);
    Vibration.vibrate([0, 300, 150, 300]);
    wake();
    if (prefs.stopAtGoal) void stop();
  }, [
    active,
    goalReached,
    prefs.goalMinutes,
    prefs.stopAtGoal,
    recording,
    stop,
    wake,
    busy,
  ]);

  const leave = () => {
    if (onExit) onExit();
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  const discard = () => {
    const current = session.current;
    if (!current || locked.current) return;
    session.current = null;
    Timelapse?.cancelRecording();
    try {
      deleteTimelapse(current.id);
    } catch {
      setError("Couldn't remove the discarded recording.");
    }
    setGoalReached(false);
  };
  const close = () => {
    if (locked.current) return;
    if (!session.current) return leave();
    Alert.alert(
      "End session?",
      canFinish
        ? "Save this timelapse or discard it."
        : "Wait for two frames before saving.",
      [
        { text: "Keep session", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => {
            discard();
            leave();
          },
        },
        ...(canFinish ? [{ text: "Save", onPress: () => void stop() }] : []),
      ],
    );
  };
  const switchCamera = async (camera: Camera) => {
    if (!Timelapse || recording || locked.current) return;
    setError("");
    locked.current = true;
    setBusy(true);
    try {
      const next = await Timelapse.startPreview(camera.id);
      setInfo(next);
      Timelapse.setLocks(prefs.lockExposure, false);
      changePrefs({ cameraId: camera.id });
    } catch (e) {
      setError(message(e, "That camera isn't available."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  if (!Timelapse || !Preview || permission === false || (!info && error)) {
    return (
      <Blank onClose={leave} insetTop={insets.top}>
        {!Timelapse || !Preview ? (
          <Empty
            icon={Video}
            title="Timelapses need the iOS app"
            detail="Update Pickle Balls to record timelapses."
          />
        ) : permission === false ? (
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
      </Blank>
    );
  }
  const landscape = width > height;
  const sourceLandscape = landscape && !Timelapse.isSimulator;
  const frame = viewfinder(
    area.width,
    area.height,
    info ? info.width / info.height : 0.75,
    sourceLandscape,
  );
  const camera = cameras.find((item) => item.id === info?.cameraId);
  const zooms = camera
    ? [1, 1.5, 2, 3].filter(
        (value) => value >= camera.minZoom && value <= camera.maxZoom,
      )
    : [];
  const banner =
    error ||
    status?.error ||
    (status?.interrupted
      ? "Camera interrupted. Waiting to resume."
      : goalReached
        ? "Goal reached"
        : null);
  const header = (
    <View
      style={[
        layout.row,
        {
          justifyContent: "space-between",
          paddingHorizontal: 12,
          paddingVertical: 6,
        },
      ]}
    >
      <RoundButton icon={X} label="Close" onPress={close} />
      <StatusPill status={status} saving={saving} />
      <RoundButton
        icon={Settings2}
        disabled={!info || busy}
        label="Session settings"
        onPress={() => setSettings(true)}
      />
    </View>
  );
  const controls = (
    <View
      style={{
        gap: 16,
        paddingVertical: 14,
        alignItems: "center",
        paddingHorizontal: 16,
      }}
    >
      <View style={{ alignItems: "center", gap: 3, width: "100%" }}>
        <Text
          style={{
            fontSize: landscape ? 34 : 42,
            fontVariant: ["tabular-nums"],
            color: c.text,
            fontWeight: "500",
            letterSpacing: -1.3,
          }}
        >
          {clock(active)}
        </Text>
        <T size={14} color={c.muted} lines={1}>
          {recording
            ? `${status?.frames ?? 0} frames${prefs.goalMinutes ? `  ·  ${prefs.goalMinutes}m goal` : ""}`
            : focus.trim() || "Tap record to start"}
        </T>
        {prefs.goalMinutes > 0 && (
          <GoalBar progress={active / (prefs.goalMinutes * 60)} />
        )}
      </View>
      <View
        style={[
          layout.row,
          { width: "100%", maxWidth: 320, justifyContent: "space-between" },
        ]}
      >
        {recording ? (
          <RoundButton
            icon={Trash2}
            disabled={busy}
            label="Discard recording"
            onPress={() =>
              Alert.alert(
                "Discard this recording?",
                "This deletes the frames captured so far.",
                [
                  { text: "Keep session", style: "cancel" },
                  { text: "Discard", style: "destructive", onPress: discard },
                ],
              )
            }
          />
        ) : (
          <RoundButton
            icon={Film}
            label="Your timelapses"
            disabled={busy}
            onPress={
              onExit
                ? leave
                : () => router.replace("/(tabs)/(you)/timelapses" as never)
            }
          />
        )}
        <RecordButton
          recording={recording}
          disabled={
            !info || busy || (recording ? !canFinish : !!status?.interrupted)
          }
          onPress={() => (recording ? void stop() : void start())}
        />
        {recording ? (
          <RoundButton
            icon={paused ? Play : Pause}
            disabled={busy || !!status?.error}
            label={paused ? "Resume" : "Pause"}
            onPress={() =>
              paused
                ? Timelapse?.resumeRecording()
                : Timelapse?.pauseRecording()
            }
          />
        ) : (
          <RoundButton
            icon={Lock}
            disabled={!info || busy}
            label={prefs.lockExposure ? "Unlock exposure" : "Lock exposure"}
            active={prefs.lockExposure}
            onPress={() => {
              Timelapse?.setLocks(!prefs.lockExposure, false);
              changePrefs({ lockExposure: !prefs.lockExposure });
            }}
          />
        )}
      </View>
    </View>
  );
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: "#08080c",
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
      onTouchStart={dimmed ? undefined : wake}
    >
      {!landscape && header}
      <View style={{ flex: 1, flexDirection: landscape ? "row" : "column" }}>
        <View
          style={{
            flex: 1,
            margin: 8,
            alignItems: "center",
            justifyContent: "center",
          }}
          onLayout={(event) => setArea(event.nativeEvent.layout)}
        >
          <View
            style={{
              ...frame,
              overflow: "hidden",
              borderRadius: 20,
              backgroundColor: c.card,
            }}
          >
            <Preview style={{ flex: 1 }} />
            <Pressable
              accessibilityLabel="Focus here"
              style={{ position: "absolute", inset: 0 }}
              onPress={(event) => {
                const { locationX, locationY } = event.nativeEvent;
                if (frame.width && frame.height)
                  void Timelapse?.focusAt(
                    locationX / frame.width,
                    locationY / frame.height,
                  ).catch(() => setError("Couldn't adjust focus."));
              }}
            >
              <AspectGuide
                aspect={sourceLandscape ? "16:9" : "9:16"}
                width={frame.width}
                height={frame.height}
              />
            </Pressable>
            {banner && <Banner text={banner} />}
          </View>
          {!info && (
            <ActivityIndicator
              color={c.text}
              style={{ position: "absolute" }}
            />
          )}
        </View>
        <View
          style={
            landscape
              ? {
                  width: Math.min(330, width * 0.44),
                  justifyContent: "space-evenly",
                }
              : undefined
          }
        >
          {landscape && header}
          {controls}
        </View>
      </View>
      {dimmed && (
        <Pressable
          accessibilityLabel="Wake screen"
          onPress={wake}
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: "#000",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <Moon color="#62616a" size={22} />
          <T size={40} color="#65646d">
            {clock(active)}
          </T>
          <T color={c.quiet}>Recording · Tap to wake</T>
        </Pressable>
      )}
      {settings && (
        <Sheet
          title="Session"
          close={() => {
            wake();
            setSettings(false);
          }}
        >
          {!recording && (cameras.length > 1 || zooms.length > 1) && (
            <View style={{ gap: 10 }}>
              {cameras.length > 1 && (
                <View style={layout.wrap}>
                  {cameras.map((item) => (
                    <Chip
                      key={item.id}
                      selected={item.id === info?.cameraId}
                      label={item.label}
                      onPress={() => void switchCamera(item)}
                    />
                  ))}
                </View>
              )}
              {zooms.length > 1 && (
                <View style={layout.wrap}>
                  {zooms.map((value) => (
                    <Chip
                      key={value}
                      label={`${value}×`}
                      selected={Math.abs((info?.zoom ?? 1) - value) < 0.05}
                      onPress={() => {
                        if (!info || busy) return;
                        Timelapse?.setZoom(value);
                        setInfo({ ...info, zoom: value });
                      }}
                    />
                  ))}
                </View>
              )}
              {error && <T color={c.danger}>{error}</T>}
            </View>
          )}
          <Field
            label="What are you working on?"
            placeholder="Homework"
            maxLength={60}
            value={focus}
            onChangeText={setFocus}
          />
          <View style={{ gap: 8 }}>
            <T size={13} weight="600">
              Capture detail
            </T>
            <Segmented<CaptureDensity>
              value={prefs.density}
              onChange={(density) => !recording && changePrefs({ density })}
              options={[
                { value: "detailed", label: "Detailed" },
                { value: "standard", label: "Standard" },
                { value: "light", label: "Light" },
              ]}
            />
            <T size={12} color={c.muted}>
              {recording
                ? "Capture detail is set for this recording."
                : `Starts at ${every(densityInterval[prefs.density])} and slows as the session grows, so an hour takes about ${prefs.density === "light" ? "250" : prefs.density === "detailed" ? "500" : "400"} MB.`}
            </T>
          </View>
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
                  onValueChange={(lockExposure) => {
                    Timelapse?.setLocks(lockExposure, false);
                    changePrefs({ lockExposure });
                  }}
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

function Blank({
  children,
  onClose,
  insetTop,
}: {
  children: ReactNode;
  onClose: () => void;
  insetTop: number;
}) {
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insetTop }}>
      <View style={{ padding: 12 }}>
        <RoundButton icon={X} label="Close" onPress={onClose} />
      </View>
      <View style={{ padding: 16 }}>{children}</View>
    </View>
  );
}

function RoundButton({
  icon: Icon,
  label,
  onPress,
  active = false,
  disabled = false,
}: {
  icon: typeof X;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  const accent = useAccent();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        opacity: disabled ? 0.4 : 1,
        width: 46,
        height: 46,
        borderRadius: 23,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? "#ffffff33" : "#ffffff1a",
      })}
    >
      <Icon size={20} color={active ? accent : "#fff"} />
    </Pressable>
  );
}

function RecordButton({
  recording,
  disabled,
  onPress,
}: {
  recording: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={recording ? "Stop and save" : "Start recording"}
      disabled={disabled}
      onPress={onPress}
      style={{
        width: 78,
        height: 78,
        borderRadius: 39,
        borderWidth: 4,
        borderColor: "#fff",
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View
        style={{
          width: recording ? 30 : 62,
          height: recording ? 30 : 62,
          borderRadius: recording ? 8 : 31,
          backgroundColor: "#ff453a",
        }}
      />
    </Pressable>
  );
}

function StatusPill({
  status,
  saving,
}: {
  status: RecorderStatus | null;
  saving: boolean;
}) {
  const state = saving ? "saving" : status?.state;
  const label =
    state === "saving"
      ? "Saving…"
      : state === "recording"
        ? status?.interrupted
          ? "Waiting for camera"
          : "Recording"
        : state === "paused"
          ? "Paused"
          : "Timelapse";
  const live = state === "recording" && !status?.interrupted;
  return (
    <View
      style={[
        layout.row,
        {
          gap: 7,
          paddingHorizontal: 12,
          height: 30,
          borderRadius: 15,
          backgroundColor: live ? "#ff453a" : "#ffffff1a",
        },
      ]}
    >
      {saving ? (
        <ActivityIndicator size="small" color="#fff" />
      ) : (
        <View
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: live ? "#fff" : c.muted,
          }}
        />
      )}
      <Text style={{ color: "#fff", fontSize: 13, fontWeight: "600" }}>
        {label}
      </Text>
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        minHeight: 44,
        borderRadius: 15,
        justifyContent: "center",
        backgroundColor: selected ? "#fff" : "#ffffff1a",
      }}
    >
      <Text
        style={{
          color: selected ? "#000" : "#fff",
          fontSize: 13,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Banner({ text }: { text: string }) {
  return (
    <View
      style={{
        position: "absolute",
        left: 12,
        right: 12,
        bottom: 12,
        padding: 10,
        borderRadius: 12,
        backgroundColor: "#000000b3",
      }}
    >
      <Text style={{ color: "#fff", fontSize: 13, textAlign: "center" }}>
        {text}
      </Text>
    </View>
  );
}

function GoalBar({ progress }: { progress: number }) {
  const accent = useAccent();
  return (
    <View
      accessibilityLabel={`${Math.min(100, Math.round(progress * 100))}% of goal`}
      style={{
        width: 160,
        height: 4,
        borderRadius: 2,
        backgroundColor: "#ffffff22",
        overflow: "hidden",
      }}
    >
      <View
        style={{
          width: `${Math.min(100, progress * 100)}%`,
          height: 4,
          backgroundColor: accent,
        }}
      />
    </View>
  );
}

/** Shades what the chosen aspect ratio will crop away. */
function AspectGuide({
  aspect,
  width,
  height,
}: {
  aspect: EditSpec["aspect"];
  width: number;
  height: number;
}) {
  const ratio = aspect === "16:9" ? 16 / 9 : 9 / 16;
  if (!width || !height) return null;
  const fitsWidth = width / height > ratio;
  const w = fitsWidth ? height * ratio : width;
  const h = fitsWidth ? height : width / ratio;
  const x = (width - w) / 2;
  const y = (height - h) / 2;
  const shade = "#00000080";
  return (
    <View pointerEvents="none" style={{ position: "absolute", inset: 0 }}>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          height: y,
          backgroundColor: shade,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: y,
          backgroundColor: shade,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: 0,
          top: y,
          width: x,
          height: h,
          backgroundColor: shade,
        }}
      />
      <View
        style={{
          position: "absolute",
          right: 0,
          top: y,
          width: x,
          height: h,
          backgroundColor: shade,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: x,
          top: y,
          width: w,
          height: h,
          borderWidth: 1,
          borderColor: "#ffffff55",
        }}
      />
      <View
        style={{
          position: "absolute",
          left: x + 8,
          top: y + 8,
          paddingHorizontal: 7,
          paddingVertical: 2,
          borderRadius: 6,
          backgroundColor: "#00000080",
        }}
      >
        <Text style={{ color: "#fff", fontSize: 11, fontWeight: "600" }}>
          {aspect}
        </Text>
      </View>
    </View>
  );
}
