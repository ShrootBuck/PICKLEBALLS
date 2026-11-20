import { File } from "expo-file-system";
import { router, useFocusEffect } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  Film,
  Images,
  Lock,
  Moon,
  Pause,
  Play,
  Settings2,
  Timer,
  Trash2,
  Upload,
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
  Image,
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
import { useAction, useApp } from "../data/state";
import {
  type CaptureDensity,
  defaultRecorderPrefs,
  defaultSpec,
  deleteTimelapse,
  densityInterval,
  type EditSpec,
  ensureExport,
  ensureThumbnail,
  exportIsCurrent,
  formatBytes,
  formatDuration,
  framesPerStage,
  getTimelapse,
  listTimelapses,
  loadPrefs,
  newSession,
  outputSeconds,
  type RecorderPrefs,
  renderEditorPreview,
  saveDraft,
  saveMeta,
  savePrefs,
  saveToPhotos,
  storageBytes,
  type TimelapseMeta,
  timelapseSupported,
  uploadTimelapse,
} from "../data/timelapses";
import {
  Badge,
  Button,
  Card,
  c,
  Empty,
  Field,
  go,
  Loading,
  layout,
  Notice,
  Row,
  radius,
  Section,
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

const aspectValues: Record<EditSpec["aspect"], number | null> = {
  // The recorder screen is portrait, so the automatic shape is vertical here.
  auto: 9 / 16,
  original: null,
  "9:16": 9 / 16,
  "4:5": 4 / 5,
  "1:1": 1,
  "16:9": 16 / 9,
};

// MARK: Recorder

export function Recorder({
  initialFocus = "",
  taskId,
}: {
  initialFocus?: string;
  taskId?: string;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { circle } = useApp();
  const [permission, setPermission] = useState<boolean | null>(null);
  const [prefs, setPrefs] = useState<RecorderPrefs>(defaultRecorderPrefs);
  const [spec, setSpec] = useState<EditSpec>(defaultSpec);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [info, setInfo] = useState<PreviewInfo | null>(null);
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [focus, setFocus] = useState(initialFocus);
  const [zoom, setZoom] = useState(1);
  const [settings, setSettings] = useState(false);
  const [dimmed, setDimmed] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [goalReached, setGoalReached] = useState(false);
  const session = useRef<{ id: string; uri: string } | null>(null);
  const lastTouch = useRef(Date.now());
  const Preview = useMemo(() => (Timelapse ? previewView() : null), []);
  const recording = status?.state === "recording" || status?.state === "paused";
  const active = status?.activeSeconds ?? 0;

  const changePrefs = (patch: Partial<RecorderPrefs>) =>
    setPrefs((current) => {
      const next = { ...current, ...patch };
      void savePrefs({ recorder: next });
      return next;
    });

  useEffect(() => {
    if (!Timelapse) return;
    const native = Timelapse;
    let live = true;
    const subscription = native.addListener("onStatus", (next) => {
      if (live) setStatus(next);
    });
    void (async () => {
      const saved = await loadPrefs();
      if (!live) return;
      setPrefs(saved.recorder);
      setSpec(saved.spec);
      const granted = await native.requestPermission();
      if (!live) return;
      setPermission(granted);
      if (!granted) return;
      const list = native.getCameras();
      setCameras(list);
      const preferred = list.some((item) => item.id === saved.recorder.cameraId)
        ? saved.recorder.cameraId
        : null;
      try {
        const next = await native.startPreview(preferred);
        if (!live) return;
        setInfo(next);
        setZoom(next.zoom);
        native.setLocks(saved.recorder.lockExposure, false);
      } catch (e) {
        if (live) setError(message(e, "The camera couldn't start."));
      }
    })();
    return () => {
      live = false;
      subscription.remove();
      if (session.current) {
        native.cancelRecording();
        deleteTimelapse(session.current.id);
        session.current = null;
      }
      native.setDimmed(false);
      native.stopPreview();
    };
  }, []);

  const wake = useCallback(() => {
    lastTouch.current = Date.now();
    setDimmed((was) => {
      if (was) Timelapse?.setDimmed(false);
      return false;
    });
  }, []);

  // Dim after a quiet stretch so long sessions save battery.
  useEffect(() => {
    if (!recording || !prefs.dim) return;
    const timer = setInterval(() => {
      if (Date.now() - lastTouch.current > 15_000)
        setDimmed((was) => {
          if (!was) Timelapse?.setDimmed(true);
          return true;
        });
    }, 1000);
    return () => clearInterval(timer);
  }, [recording, prefs.dim]);

  const stop = useCallback(async () => {
    const current = session.current;
    if (!Timelapse || !current) return;
    setSaving(true);
    wake();
    try {
      const summary = await Timelapse.stopRecording();
      const meta: TimelapseMeta = {
        id: current.id,
        createdAt: summary.startedAt,
        summary,
        spec: { ...spec, focus: focus.trim(), circle: circle?.name ?? "" },
        taskId,
      };
      saveMeta(meta);
      session.current = null;
      router.replace(`/(tabs)/(you)/timelapses/${current.id}` as never);
    } catch (e) {
      deleteTimelapse(current.id);
      session.current = null;
      setError(message(e, "The recording couldn't be saved."));
    } finally {
      setSaving(false);
    }
  }, [circle?.name, focus, spec, taskId, wake]);

  useEffect(() => {
    if (!recording || !prefs.goalMinutes || goalReached) return;
    if (active < prefs.goalMinutes * 60) return;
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
  ]);

  const start = async () => {
    if (!Timelapse) return;
    setError("");
    setGoalReached(false);
    const next = newSession();
    session.current = next;
    try {
      await Timelapse.startRecording(
        next.uri,
        densityInterval[prefs.density],
        framesPerStage,
      );
      saveDraft(next.id, {
        spec: { ...spec, focus: focus.trim(), circle: circle?.name ?? "" },
        taskId,
      });
      lastTouch.current = Date.now();
    } catch (e) {
      deleteTimelapse(next.id);
      session.current = null;
      setError(message(e, "Recording couldn't start."));
    }
  };

  const discard = () => {
    const current = session.current;
    Timelapse?.cancelRecording();
    if (current) deleteTimelapse(current.id);
    session.current = null;
  };

  const leave = () =>
    router.canGoBack() ? router.back() : router.replace("/" as never);

  const close = () => {
    if (!recording) return leave();
    Alert.alert("Stop recording?", "Save what you have, or discard it.", [
      { text: "Keep recording", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          discard();
          leave();
        },
      },
      { text: "Save", onPress: () => void stop() },
    ]);
  };

  const switchCamera = async (camera: Camera) => {
    if (!Timelapse || recording) return;
    try {
      const next = await Timelapse.startPreview(camera.id);
      setInfo(next);
      setZoom(next.zoom);
      Timelapse.setLocks(prefs.lockExposure, false);
      changePrefs({ cameraId: camera.id });
    } catch (e) {
      setError(message(e, "That camera isn't available."));
    }
  };

  if (!Timelapse || !Preview)
    return (
      <Blank onClose={leave} insetTop={insets.top}>
        <Empty
          icon={Video}
          title="Timelapses need the iPhone app"
          detail="Update Pickle Balls on your iPhone to record timelapses."
        />
      </Blank>
    );
  if (permission === false)
    return (
      <Blank onClose={leave} insetTop={insets.top}>
        <Empty
          icon={Video}
          title="Camera access is off"
          detail="Allow camera access for Pickle Balls in Settings to record timelapses."
          action={
            <Button
              kind="primary"
              label="Open Settings"
              onPress={() => void Linking.openSettings()}
            />
          }
        />
      </Blank>
    );

  // Fill the width when there's room; otherwise shrink to leave space for
  // the timer and controls.
  const ratio = info ? info.height / info.width : 4 / 3;
  const room = height - insets.top - insets.bottom - 52 - 250;
  const previewHeight = Math.min(width * ratio, room);
  const previewWidth = previewHeight / ratio;
  const camera = cameras.find((item) => item.id === info?.cameraId);
  const zooms = camera
    ? [1, 1.5, 2, 3].filter((value) => value <= camera.maxZoom)
    : [1];

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }} onTouchStart={wake}>
      <View style={{ height: insets.top }} />
      <View
        style={[
          layout.row,
          {
            height: 52,
            paddingHorizontal: 12,
            justifyContent: "space-between",
          },
        ]}
      >
        <RoundButton icon={X} label="Close" onPress={close} />
        <StatusPill status={status} saving={saving} />
        <RoundButton
          icon={Settings2}
          label="Session settings"
          onPress={() => setSettings(true)}
        />
      </View>
      <View
        style={{
          width: previewWidth,
          height: previewHeight,
          alignSelf: "center",
          overflow: "hidden",
          borderRadius: previewWidth < width ? 18 : 0,
        }}
      >
        <Preview style={{ flex: 1 }} />
        <Pressable
          accessibilityLabel="Focus here"
          style={{ position: "absolute", inset: 0 }}
          onPress={(event) => {
            const { locationX, locationY } = event.nativeEvent;
            void Timelapse?.focusAt(
              locationX / previewWidth,
              locationY / previewHeight,
            );
          }}
        >
          <AspectGuide
            aspect={spec.aspect}
            width={previewWidth}
            height={previewHeight}
          />
        </Pressable>
        {status?.interrupted && recording && (
          <Banner text="Paused while the camera is unavailable. Recording picks up when you're back." />
        )}
        {goalReached && <Banner text="Goal reached. Nice work." />}
      </View>
      <View
        style={{ flex: 1, justifyContent: "space-between", paddingTop: 14 }}
      >
        <View style={{ alignItems: "center", gap: 6, paddingHorizontal: 16 }}>
          <Text
            style={{
              color: "#fff",
              fontSize: 44,
              fontWeight: "300",
              fontVariant: ["tabular-nums"],
              letterSpacing: -1,
            }}
          >
            {clock(active)}
          </Text>
          <T size={13} color={c.muted} lines={1}>
            {recording
              ? `${status?.frames ?? 0} frames · ${every(status?.interval ?? 0.5)}`
              : focus.trim() || "Tap the gear to name this session"}
          </T>
          {prefs.goalMinutes > 0 && (
            <GoalBar progress={active / (prefs.goalMinutes * 60)} />
          )}
          {!recording && cameras.length > 0 && (
            <View
              style={[layout.wrap, { justifyContent: "center", marginTop: 6 }]}
            >
              {cameras.map((item) => (
                <Chip
                  key={item.id}
                  label={item.label}
                  selected={item.id === info?.cameraId}
                  onPress={() => void switchCamera(item)}
                />
              ))}
              {zooms.length > 1 &&
                zooms.map((value) => (
                  <Chip
                    key={value}
                    label={`${value}×`}
                    selected={Math.abs(zoom - value) < 0.05}
                    onPress={() => {
                      Timelapse?.setZoom(value);
                      setZoom(value);
                    }}
                  />
                ))}
            </View>
          )}
          <Notice message={error || status?.error || undefined} />
        </View>
        <View
          style={[
            layout.row,
            {
              justifyContent: "space-between",
              paddingHorizontal: 28,
              paddingBottom: insets.bottom + 18,
            },
          ]}
        >
          {recording ? (
            <RoundButton
              icon={Trash2}
              label="Discard recording"
              onPress={() =>
                Alert.alert(
                  "Discard this recording?",
                  "The frames captured so far will be deleted.",
                  [
                    { text: "Keep recording", style: "cancel" },
                    { text: "Discard", style: "destructive", onPress: discard },
                  ],
                )
              }
            />
          ) : (
            <RoundButton
              icon={Film}
              label="Your timelapses"
              onPress={() => go("/timelapses")}
            />
          )}
          <RecordButton
            recording={recording}
            disabled={!info || saving}
            onPress={() => (recording ? void stop() : void start())}
          />
          {recording ? (
            <RoundButton
              icon={status?.state === "paused" ? Play : Pause}
              label={status?.state === "paused" ? "Resume" : "Pause"}
              onPress={() =>
                status?.state === "paused"
                  ? Timelapse?.resumeRecording()
                  : Timelapse?.pauseRecording()
              }
            />
          ) : (
            <RoundButton
              icon={Lock}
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
          <Moon color="#3a3a40" size={22} />
          <Text
            style={{
              color: "#55555c",
              fontSize: 40,
              fontWeight: "300",
              fontVariant: ["tabular-nums"],
            }}
          >
            {clock(active)}
          </Text>
          <Text style={{ color: "#3f3f45", fontSize: 13 }}>
            Still recording. Tap to wake.
          </Text>
        </Pressable>
      )}
      {settings && (
        <Sheet title="Session" close={() => setSettings(false)}>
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
}: {
  icon: typeof X;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  const accent = useAccent();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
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
        height: 30,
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
  const ratio = aspectValues[aspect];
  if (!ratio) return null;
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

// MARK: Editor

const positions = { start: 0.04, middle: 0.5, end: 1 } as const;

export function TimelapseEditor({ id }: { id: string }) {
  const { circle } = useApp();
  const window = useWindowDimensions();
  const action = useAction();
  const [meta, setMeta] = useState<TimelapseMeta | null>();
  const [spec, setSpec] = useState<EditSpec>();
  const [preview, setPreview] = useState<{
    uri: string;
    width: number;
    height: number;
  }>();
  const [rendering, setRendering] = useState(false);
  const [position, setPosition] = useState<keyof typeof positions>("end");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [playing, setPlaying] = useState(false);
  const [note, setNote] = useState("");
  const [bytes, setBytes] = useState(0);

  useEffect(() => {
    void getTimelapse(id).then((value) => {
      setMeta(value);
      if (value) setSpec(value.spec);
      setBytes(storageBytes(id));
    });
  }, [id]);

  const loaded = meta != null;
  // Redraw the still whenever the look changes.
  useEffect(() => {
    if (!loaded || !spec) return;
    let live = true;
    const timer = setTimeout(async () => {
      setRendering(true);
      try {
        const next = await renderEditorPreview(id, spec, positions[position]);
        if (!live) return;
        setPreview((old) => {
          if (old) {
            const file = new File(old.uri);
            if (file.exists) file.delete();
          }
          return next;
        });
      } catch (e) {
        if (live) setError(message(e, "The preview couldn't be drawn."));
      } finally {
        if (live) setRendering(false);
      }
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, loaded, spec, position]);

  if (meta === undefined || !spec) return <Loading />;
  if (meta === null)
    return (
      <Empty
        icon={Film}
        title="Timelapse not found"
        detail="It may have been deleted from this phone."
      />
    );

  const current = { ...meta, spec };
  // Edits save right away, and the look becomes the default for next time.
  const update = (patch: Partial<EditSpec>) => {
    setDone("");
    const next = { ...spec, ...patch };
    setSpec(next);
    const saved = { ...meta, spec: next };
    setMeta(saved);
    saveMeta(saved);
    void savePrefs({ spec: next });
  };
  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError("");
    setDone("");
    try {
      await work();
    } catch (e) {
      setError(message(e, "Something went wrong."));
    } finally {
      setBusy("");
      setBytes(storageBytes(id));
    }
  };
  const progress = (value: number) =>
    setBusy(`Rendering ${Math.round(value * 100)}%`);
  const length = outputSeconds(spec, meta.summary.activeSeconds);
  const ready = exportIsCurrent(current);

  return (
    <>
      <View style={{ gap: 10 }}>
        <View
          style={{
            alignSelf: "center",
            // Half the screen tall at most, so the controls stay in view.
            ...frame(
              preview ? preview.width / preview.height : 9 / 16,
              Math.min(window.width - 32, 420),
              Math.max(260, window.height * 0.5),
            ),
            borderRadius: 18,
            overflow: "hidden",
            backgroundColor: c.card,
            borderWidth: 1,
            borderColor: c.edge,
          }}
        >
          {preview && (
            <Image
              accessibilityLabel="Timelapse preview"
              source={{ uri: preview.uri }}
              style={{ width: "100%", height: "100%" }}
              resizeMode="contain"
            />
          )}
          {(rendering || !preview) && (
            <View
              style={{
                position: "absolute",
                top: 10,
                left: 10,
                padding: 6,
                borderRadius: 10,
                backgroundColor: "#000000a0",
              }}
            >
              <ActivityIndicator size="small" color="#fff" />
            </View>
          )}
        </View>
        <Segmented
          value={position}
          onChange={setPosition}
          options={[
            { value: "start", label: "Start" },
            { value: "middle", label: "Middle" },
            { value: "end", label: "End" },
          ]}
        />
      </View>
      <View style={{ gap: 10 }}>
        <Button
          full
          kind="primary"
          icon={Images}
          label={
            busy ||
            (meta.export?.savedToPhotos && ready
              ? "Saved to Photos"
              : "Save to Photos")
          }
          disabled={!!busy}
          onPress={() =>
            run("Rendering…", async () => {
              setMeta(await saveToPhotos(current, progress));
              setDone("Saved to Photos.");
            })
          }
        />
        <Button
          full
          icon={Play}
          label={ready ? "Play video" : "Render and play"}
          disabled={!!busy}
          onPress={() =>
            run("Rendering…", async () => {
              setMeta(await ensureExport(current, progress));
              setPlaying(true);
            })
          }
        />
        <Notice message={error} />
        {done ? (
          <T size={13} color={c.mint}>
            {done}
          </T>
        ) : null}
      </View>
      {meta.taskId && (
        <Section
          title="Submit as proof"
          detail="Uploads this timelapse with a Recorded in app badge."
        >
          <Card>
            <Field
              label="Proof note"
              multiline
              maxLength={500}
              value={note}
              onChangeText={setNote}
            />
            <Notice message={action.error} />
            <Button
              full
              kind="primary"
              icon={Upload}
              label={busy || "Submit proof"}
              disabled={!!busy || action.busy || !circle}
              onPress={() =>
                action.run(async () => {
                  if (!circle || !meta.taskId) return;
                  setBusy("Rendering…");
                  try {
                    const uploaded = await uploadTimelapse(
                      circle.id,
                      current,
                      setBusy,
                    );
                    setMeta(uploaded.meta);
                    await action.mutate(
                      `/api/commitments/${meta.taskId}/proof`,
                      "POST",
                      { mediaIds: [uploaded.id], note },
                    );
                    setDone(
                      "Proof submitted. It appears once processing finishes.",
                    );
                  } finally {
                    setBusy("");
                  }
                })
              }
            />
          </Card>
        </Section>
      )}
      <Section title="Overlay">
        <Card>
          <Segmented<EditSpec["style"]>
            value={spec.style}
            onChange={(style) => update({ style })}
            options={[
              { value: "glass", label: "Card" },
              { value: "pill", label: "Pill" },
              { value: "minimal", label: "Minimal" },
              { value: "bold", label: "Bold" },
              { value: "none", label: "None" },
            ]}
          />
          {spec.style !== "none" && (
            <>
              <Segmented<EditSpec["position"]>
                value={spec.position}
                onChange={(position) => update({ position })}
                options={[
                  { value: "top", label: "Top" },
                  { value: "bottom", label: "Bottom" },
                ]}
              />
              <Segmented<EditSpec["tint"]>
                value={spec.tint}
                onChange={(tint) => update({ tint })}
                options={[
                  { value: "dark", label: "Dark" },
                  { value: "light", label: "Light" },
                ]}
              />
              <Segmented<EditSpec["timeMode"]>
                value={spec.timeMode}
                onChange={(timeMode) => update({ timeMode })}
                options={[
                  { value: "final", label: "Total time" },
                  { value: "live", label: "Counting up" },
                ]}
              />
            </>
          )}
        </Card>
      </Section>
      {spec.style !== "none" && (
        <Section title="Stats" detail="Turn any of these off, any time.">
          <Card list>
            <StatToggle
              title="Time"
              detail={formatDuration(meta.summary.activeSeconds)}
              value={spec.showTime}
              onChange={(showTime) => update({ showTime })}
            />
            <StatToggle
              title="Focus"
              detail={spec.focus || "Add a label below"}
              value={spec.showFocus}
              onChange={(showFocus) => update({ showFocus })}
            />
            <StatToggle
              title="Session times"
              detail="When you started and stopped"
              value={spec.showRange}
              onChange={(showRange) => update({ showRange })}
            />
            <StatToggle
              title="Date"
              value={spec.showDate}
              onChange={(showDate) => update({ showDate })}
            />
            <StatToggle
              title="Circle"
              detail={spec.circle || "Add a name below"}
              value={spec.showCircle}
              onChange={(showCircle) => update({ showCircle })}
            />
          </Card>
          <Field
            label="Focus label"
            placeholder="Homework"
            maxLength={60}
            value={spec.focus}
            onChangeText={(focus) => update({ focus })}
          />
          <Field
            label="Circle name"
            maxLength={60}
            value={spec.circle}
            onChangeText={(circleName) => update({ circle: circleName })}
          />
        </Section>
      )}
      <Section
        title="Length"
        detail={`${Math.round(length)}s long, about ${Math.max(1, Math.round(meta.summary.activeSeconds / length))}× real speed`}
      >
        <Card>
          <Segmented<EditSpec["lengthMode"]>
            value={spec.lengthMode}
            onChange={(lengthMode) => update({ lengthMode })}
            options={[
              { value: "fit", label: "Fit to length" },
              { value: "speed", label: "Set speed" },
            ]}
          />
          {spec.lengthMode === "fit" ? (
            <Segmented
              value={String(spec.targetSeconds)}
              onChange={(value) => update({ targetSeconds: Number(value) })}
              options={[5, 10, 15, 30, 60].map((value) => ({
                value: String(value),
                label: `${value}s`,
              }))}
            />
          ) : (
            <Segmented
              value={String(spec.speed)}
              onChange={(value) => update({ speed: Number(value) })}
              options={[30, 60, 120, 300, 600].map((value) => ({
                value: String(value),
                label: `${value}×`,
              }))}
            />
          )}
        </Card>
      </Section>
      <Section title="Recording">
        <Card list>
          <Row
            title="Recorded"
            detail={new Date(meta.summary.startedAt).toLocaleString()}
          />
          <Row
            title="Session"
            detail={`${formatDuration(meta.summary.activeSeconds)} · ${meta.summary.frames} frames`}
          />
          <Row
            title="Camera"
            detail={`${meta.summary.camera || "Camera"} · ${meta.summary.width}×${meta.summary.height}`}
          />
          <Row title="On this phone" detail={formatBytes(bytes)} />
        </Card>
        {meta.recovered && (
          <T size={12} color={c.muted}>
            This session ended unexpectedly. Everything up to the last few
            seconds was saved.
          </T>
        )}
        <T size={12} color={c.muted}>
          To share it in a check-in or comment, tap Attach a timelapse when
          adding photos.
        </T>
        <Button
          kind="danger"
          icon={Trash2}
          label="Delete timelapse"
          onPress={() =>
            Alert.alert(
              "Delete this timelapse?",
              "It's removed from this phone. Copies in Photos and posts you already shared stay.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => {
                    deleteTimelapse(id);
                    router.canGoBack()
                      ? router.back()
                      : router.replace("/timelapses" as never);
                  },
                },
              ],
            )
          }
        />
      </Section>
      {playing && meta.export && (
        <Sheet title="Timelapse" close={() => setPlaying(false)}>
          <LocalVideo
            uri={meta.export.uri}
            ratio={meta.export.width / meta.export.height}
          />
          <T size={12} color={c.muted}>
            {meta.export.width}×{meta.export.height} ·{" "}
            {formatBytes(meta.export.sizeBytes)}
          </T>
        </Sheet>
      )}
    </>
  );
}

/** The largest box of this aspect ratio within the limits. */
function frame(ratio: number, maxWidth: number, maxHeight: number) {
  const width = Math.min(maxWidth, maxHeight * ratio);
  return { width, height: width / ratio };
}

function StatToggle({
  title,
  detail,
  value,
  onChange,
}: {
  title: string;
  detail?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Row
      title={title}
      detail={detail}
      right={<Toggle label={title} value={value} onValueChange={onChange} />}
    />
  );
}

function LocalVideo({ uri, ratio }: { uri: string; ratio: number }) {
  const player = useVideoPlayer({ uri }, (instance) => {
    instance.loop = true;
    instance.play();
  });
  return (
    <VideoView
      player={player}
      nativeControls
      fullscreenOptions={{ enable: true }}
      style={{
        width: "100%",
        aspectRatio: ratio,
        maxHeight: 480,
        borderRadius: radius.control,
      }}
    />
  );
}

// MARK: Library

export function TimelapseLibrary() {
  const [items, setItems] = useState<TimelapseMeta[]>();
  // Refresh when returning from the recorder or editor.
  useFocusEffect(
    useCallback(() => {
      void listTimelapses().then(setItems);
    }, []),
  );
  if (!timelapseSupported)
    return (
      <Empty
        icon={Timer}
        title="Timelapses need the iPhone app"
        detail="Record and edit timelapses in Pickle Balls on iPhone."
      />
    );
  return (
    <>
      <Button
        full
        kind="primary"
        icon={Video}
        label="Record a timelapse"
        onPress={() => go("/timelapse/record")}
      />
      {!items ? (
        <Loading />
      ) : items.length ? (
        <Card list>
          {items.map((item) => (
            <TimelapseRow
              key={item.id}
              meta={item}
              onPress={() => go(`/timelapses/${item.id}`)}
            />
          ))}
        </Card>
      ) : (
        <Empty
          icon={Film}
          title="No timelapses yet"
          detail="Record a work session and it lands here, ready to style, save to Photos, or attach as proof."
        />
      )}
    </>
  );
}

function TimelapseRow({
  meta,
  onPress,
}: {
  meta: TimelapseMeta;
  onPress: () => void;
}) {
  const [thumbnail, setThumbnail] = useState<string>();
  useEffect(() => {
    let live = true;
    void ensureThumbnail(meta)
      .then((uri) => live && setThumbnail(uri))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [meta]);
  const date = new Date(meta.createdAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return (
    <Row
      title={meta.spec.focus || "Timelapse"}
      detail={`${date} · ${formatDuration(meta.summary.activeSeconds)} · ${formatBytes(storageBytes(meta.id))}`}
      onPress={onPress}
      left={
        <View
          style={{
            width: 44,
            height: 55,
            borderRadius: 8,
            overflow: "hidden",
            backgroundColor: c.raised,
          }}
        >
          {thumbnail && (
            <Image
              accessibilityIgnoresInvertColors
              source={{ uri: thumbnail }}
              style={{ width: 44, height: 55 }}
            />
          )}
        </View>
      }
      right={
        meta.export?.savedToPhotos ? (
          <Badge label="In Photos" tone="success" />
        ) : undefined
      }
    />
  );
}

// MARK: Attach

/** Lets any media picker add a timelapse from this phone. */
export function TimelapseAttach({
  disabled,
  onAttach,
  compact = false,
}: {
  disabled?: boolean;
  onAttach: (id: string) => void;
  compact?: boolean;
}) {
  const { circle } = useApp();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<TimelapseMeta[]>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  if (!timelapseSupported) return null;
  return (
    <>
      <Button
        kind={compact ? "secondary" : "outline"}
        compact={compact}
        full={!compact}
        icon={Timer}
        label={status || "Timelapse"}
        disabled={disabled || !!status}
        onPress={() => {
          setError("");
          setOpen(true);
          void listTimelapses().then(setItems);
        }}
      />
      <Notice message={error} />
      {open && (
        <Sheet title="Attach a timelapse" close={() => setOpen(false)}>
          {!items ? (
            <Loading />
          ) : items.length ? (
            <Card list>
              {items.map((item) => (
                <TimelapseRow
                  key={item.id}
                  meta={item}
                  onPress={async () => {
                    if (!circle) return;
                    setOpen(false);
                    setStatus("Rendering…");
                    try {
                      const uploaded = await uploadTimelapse(
                        circle.id,
                        item,
                        setStatus,
                      );
                      onAttach(uploaded.id);
                    } catch (e) {
                      setError(message(e, "The timelapse couldn't upload."));
                    } finally {
                      setStatus("");
                    }
                  }}
                />
              ))}
            </Card>
          ) : (
            <Empty
              icon={Film}
              title="No timelapses yet"
              detail="Record one, then come back to attach it."
            />
          )}
          <Button
            full
            icon={Video}
            label="Record a new timelapse"
            onPress={() => {
              setOpen(false);
              go("/timelapse/record");
            }}
          />
        </Sheet>
      )}
    </>
  );
}
