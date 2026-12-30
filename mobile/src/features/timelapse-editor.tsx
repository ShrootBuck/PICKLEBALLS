import { router } from "expo-router";
import {
  Check,
  ChevronLeft,
  Film,
  Images,
  Info,
  ListVideo,
  Palette,
  Paperclip,
  Timer,
  Trash2,
  Type,
  Upload,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SocialTask } from "../../../lib/social-types";
import { canSubmitProof } from "../../../lib/task-policy";
import {
  formatDuration,
  lengthChoices,
  outputSeconds,
  speedChoices,
} from "../data/capture";
import { useAction, useApp, useResource } from "../data/state";
import {
  cancelRender,
  deleteTimelapse,
  type EditSpec,
  ensureExport,
  exportIsCurrent,
  formatBytes,
  getTimelapse,
  type RenderedTimelapse,
  saveMeta,
  savePrefs,
  saveToPhotos,
  storageBytes,
  type TimelapseMeta,
  timelapseSupported,
  uploadTimelapse,
} from "../data/timelapses";
import {
  alpha,
  Button,
  Card,
  c,
  Empty,
  Field,
  IconButton,
  Loading,
  layout,
  Notice,
  Row,
  Sheet,
  T,
  Toggle,
  useAccent,
} from "../ui/kit";
import { ClipPlayer } from "./timelapse-player";

type Panel = "timing" | "style" | "labels" | "info" | "proof";
type Update = (patch: Partial<EditSpec>) => void;
const tools = [
  { value: "timing", label: "Timing", icon: Timer },
  { value: "style", label: "Style", icon: Palette },
  { value: "labels", label: "Labels", icon: Type },
] as const;
const looks = [
  { value: "minimal", label: "Clean" },
  { value: "glass", label: "Glass" },
  { value: "pill", label: "Pill" },
  { value: "bold", label: "Bold" },
  { value: "none", label: "Off" },
] as const;

function back() {
  if (router.canGoBack()) router.back();
  else router.replace("/timelapses" as never);
}

export function TimelapseEditor({
  id,
  close = back,
  attach,
}: {
  id: string;
  close?: () => void;
  attach?: (id: string, uri: string) => void;
}) {
  const safe = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [{ width, height }, setSize] = useState({
    width: window.width,
    height: window.height,
  });
  const wide = width - safe.left - safe.right >= 680 || width > height;
  const inspector = wide && height >= 630;
  const accent = useAccent();
  const { circle } = useApp();
  const action = useAction();
  const [meta, setMeta] = useState<TimelapseMeta | null>();
  const latest = useRef<TimelapseMeta | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<{ label: string; cancel?: () => void }>();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const locked = useRef(false);
  const task = useResource<{ mine: boolean; task: SocialTask }>(
    !attach && meta?.taskId && (!meta.circleId || circle?.id === meta.circleId)
      ? `/api/mobile/task?id=${encodeURIComponent(meta.taskId)}`
      : null,
  );
  const remember = useCallback((value: TimelapseMeta | null) => {
    latest.current = value;
    setMeta(value);
  }, []);
  useEffect(() => {
    let live = true;
    void getTimelapse(id)
      .then((value) => {
        if (live) remember(value);
      })
      .catch(() => {
        if (live) remember(null);
      });
    return () => {
      live = false;
    };
  }, [id, remember]);

  const exit = () => {
    if (locked.current) return;
    locked.current = true;
    close();
  };
  const insets = {
    paddingTop: safe.top,
    paddingBottom: Math.max(safe.bottom, 8),
    paddingLeft: safe.left,
    paddingRight: safe.right,
  };
  if (!meta || !timelapseSupported)
    return (
      <View
        style={[styles.root, insets]}
        onLayout={(event) => setSize(event.nativeEvent.layout)}
      >
        <IconButton label="Back" icon={ChevronLeft} onPress={exit} />
        <View style={styles.center}>
          {meta === undefined ? (
            <Loading />
          ) : (
            <Empty
              icon={Film}
              title={
                timelapseSupported
                  ? "Timelapse not found"
                  : "Open this recording in the iOS app"
              }
              detail="Recordings are stored on the device that captured them."
            />
          )}
        </View>
      </View>
    );
  const { summary, spec } = meta;
  const panelWidth = wide
    ? Math.min(420, Math.max(298, (width - safe.left - safe.right) * 0.41))
    : width;
  const saved = !!meta.export?.savedToPhotos && exportIsCurrent(meta);
  const linked = task.data?.task;
  const proof = !!(
    meta.taskId &&
    task.data?.mine &&
    linked &&
    !submitted &&
    canSubmitProof({
      ...linked,
      dueAt: new Date(linked.dueAt),
      proofSubmittedAt: linked.proofSubmittedAt
        ? new Date(linked.proofSubmittedAt)
        : null,
    }) &&
    (!linked.proof || linked.proof.reviewStatus === "CHALLENGED")
  );
  const update: Update = (patch) => {
    const current = latest.current;
    if (locked.current || !current) return;
    const next = { ...current, spec: { ...current.spec, ...patch } };
    try {
      saveMeta(next);
      remember(next);
      setError("");
      void savePrefs({ spec: patch }).catch(() =>
        setError("Couldn't save your defaults for the next recording."),
      );
    } catch {
      setError("Couldn't save changes. Check the space on this device.");
    }
  };
  const run = async (work: (clip: RenderedTimelapse) => Promise<void>) => {
    if (locked.current || !latest.current) return;
    locked.current = true;
    setError("");
    let rendering = true;
    let cancelled = false;
    const cancel = () => {
      if (!rendering || cancelled) return;
      cancelled = true;
      setBusy({ label: "Canceling…" });
      cancelRender();
    };
    try {
      setBusy({ label: "Preparing video…" });
      const clip = await ensureExport(latest.current, (progress) => {
        if (rendering && !cancelled)
          setBusy({
            label: `Rendering ${Math.round(progress * 100)}%`,
            cancel,
          });
      });
      rendering = false;
      remember(clip);
      // A cancel during the final frame must still prevent saving or uploading.
      if (!cancelled) await work(clip);
    } catch (e) {
      if (cancelled) return;
      setError(
        e instanceof Error
          ? e.message
          : "Couldn't finish the video. Please try again.",
      );
    } finally {
      rendering = false;
      setBusy(undefined);
      locked.current = false;
    }
  };
  const add = async (clip: RenderedTimelapse) => {
    if (!circle) throw new Error("Select a circle before attaching a video.");
    setBusy({ label: "Uploading timelapse…" });
    return uploadTimelapse(circle.id, clip);
  };
  const save = () =>
    run(async (clip) => {
      setBusy({ label: "Saving to Photos…" });
      remember(await saveToPhotos(clip));
    });
  const remove = () =>
    Alert.alert(
      "Delete this timelapse?",
      "This removes the recording from this device. Copies in Photos and posts stay.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            if (locked.current) return;
            try {
              deleteTimelapse(id);
              exit();
            } catch {
              setPanel(null);
              setError("Couldn't delete this recording.");
            }
          },
        },
      ],
    );
  const progress = busy && (
    <View
      accessibilityLiveRegion="polite"
      style={[layout.row, styles.progress]}
    >
      <ActivityIndicator color={accent} />
      <T weight="600">{busy.label}</T>
      {busy.cancel && (
        <Button label="Cancel" compact kind="plain" onPress={busy.cancel} />
      )}
    </View>
  );
  const actions = progress ?? (
    <View style={layout.row}>
      <View style={layout.flex}>
        <Button
          full
          kind={attach || proof ? "secondary" : "primary"}
          icon={saved ? Check : Images}
          label={
            saved
              ? "Saved"
              : (attach || proof) && panelWidth < 378
                ? "Save"
                : "Save to Photos"
          }
          onPress={save}
          disabled={saved}
        />
      </View>
      {attach ? (
        <View style={layout.flex}>
          <Button
            full
            icon={Paperclip}
            label="Attach"
            kind="primary"
            onPress={() =>
              run(async (clip) => attach(await add(clip), clip.export.uri))
            }
          />
        </View>
      ) : proof ? (
        <View style={layout.flex}>
          <Button
            full
            icon={Upload}
            label="Use as proof"
            kind="primary"
            onPress={() => setPanel("proof")}
          />
        </View>
      ) : null}
    </View>
  );

  const compactPanel = panel ?? (wide ? "timing" : null);
  const bar = (
    <View style={styles.tools}>
      {tools.map(({ value, label, icon: Icon }) => {
        const active = compactPanel === value;
        return (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: active, disabled: !!busy }}
            disabled={!!busy}
            onPress={() => setPanel(active && !wide ? null : value)}
            style={({ pressed }) => [
              styles.tool,
              {
                backgroundColor: active
                  ? alpha(accent, 0.13)
                  : pressed
                    ? c.raised
                    : "transparent",
              },
            ]}
          >
            <Icon size={20} color={active ? accent : c.text} />
            <T
              lines={1}
              size={13}
              weight="600"
              color={active ? accent : c.text}
            >
              {label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
  const editing = compactPanel === "timing" || compactPanel === "style";
  const controls = (
    <View style={[styles.controls, wide && styles.column]}>
      {inspector ? (
        <ScrollView
          style={layout.flex}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{ paddingTop: 4, paddingBottom: 16 }}
        >
          <View pointerEvents={busy ? "none" : "auto"} style={{ gap: 22 }}>
            <View style={{ gap: 11 }}>
              <T weight="600" size={17}>
                Timing
              </T>
              <Timing meta={meta} update={update} />
            </View>
            <View style={{ gap: 11 }}>
              <T weight="600" size={17}>
                Style
              </T>
              <StylePanel spec={spec} update={update} />
            </View>
            <View style={{ gap: 12 }}>
              <T weight="600" size={17}>
                Labels
              </T>
              <Labels spec={spec} update={update} />
            </View>
          </View>
        </ScrollView>
      ) : (
        <>
          {bar}
          {editing && (
            <ScrollView
              key={panel}
              style={
                wide ? layout.flex : { maxHeight: Math.min(height * 0.24, 190) }
              }
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.options}
            >
              <View pointerEvents={busy ? "none" : "auto"}>
                {compactPanel === "timing" ? (
                  <Timing meta={meta} update={update} />
                ) : (
                  <StylePanel spec={spec} update={update} />
                )}
              </View>
            </ScrollView>
          )}
          {wide && !editing && <View style={layout.flex} />}
        </>
      )}
      <Notice message={error || task.error} />
      {submitted && (
        <T color={c.mint}>Proof submitted. It will appear after processing.</T>
      )}
      {actions}
    </View>
  );
  return (
    <View
      style={[styles.root, insets]}
      onLayout={(event) => setSize(event.nativeEvent.layout)}
    >
      {!expanded && (
        <View style={styles.header}>
          <IconButton label="Back" icon={ChevronLeft} onPress={exit} />
          <View style={styles.title}>
            <T weight="600" size={17} lines={1}>
              {spec.focus.trim() || "Timelapse"}
            </T>
            <T size={13} color={c.muted} lines={1}>
              {formatDuration(summary.activeSeconds)} recorded ·{" "}
              {summary.frames} frames
            </T>
          </View>
          <IconButton
            icon={Info}
            label="Recording details"
            onPress={() => {
              if (!busy) setPanel("info");
            }}
          />
        </View>
      )}
      <View style={[layout.flex, { flexDirection: wide ? "row" : "column" }]}>
        <ClipPlayer
          meta={meta}
          expanded={expanded}
          expand={() => setExpanded((v) => !v)}
          suspended={
            !!busy ||
            panel === "labels" ||
            panel === "info" ||
            panel === "proof"
          }
        />
        {!expanded &&
          (wide ? (
            <View
              style={{
                width: panelWidth,
              }}
            >
              {controls}
            </View>
          ) : (
            controls
          ))}
      </View>
      {panel === "labels" && (
        <Sheet title="Labels" close={() => setPanel(null)}>
          <Labels spec={spec} update={update} />
          <Notice message={error} />
        </Sheet>
      )}
      {panel === "info" && (
        <Sheet title="Recording details" close={() => setPanel(null)}>
          <Card list>
            <Row
              title="Recorded"
              detail={new Date(summary.startedAt).toLocaleString()}
            />
            <Row
              title="Session"
              detail={`${formatDuration(summary.activeSeconds)} · ${summary.frames} frames`}
            />
            <Row
              title="Camera"
              detail={`${summary.camera || "Camera"} · ${summary.width}×${summary.height}`}
            />
            <Row
              title="On this device"
              detail={formatBytes(storageBytes(id))}
            />
          </Card>
          {meta.recovered && (
            <T color={c.muted}>
              Recovered from an interrupted session. The last frames may be
              missing.
            </T>
          )}
          {meta.taskId && meta.circleId && meta.circleId !== circle?.id && (
            <T color={c.muted}>
              Switch to the original circle to submit this as proof.
            </T>
          )}
          <Button
            full
            kind="danger"
            icon={Trash2}
            label="Delete timelapse"
            onPress={remove}
          />
        </Sheet>
      )}
      {panel === "proof" && (
        <Sheet
          title="Submit proof"
          dismissible={!busy && !action.busy}
          close={() => {
            if (!locked.current) setPanel(null);
          }}
        >
          <T size={18} weight="600">
            {linked?.title}
          </T>
          <T color={c.muted}>Share this video with {circle?.name}.</T>
          <Field
            label="Note (optional)"
            multiline
            maxLength={500}
            value={note}
            onChangeText={setNote}
          />
          <Notice message={error || action.error} />
          {progress ?? (
            <Button
              full
              icon={Upload}
              kind="primary"
              label="Submit proof"
              disabled={!proof || action.busy}
              onPress={() =>
                action.run(() =>
                  run(async (clip) => {
                    if (!clip.taskId || !proof) return;
                    const mediaId = await add(clip);
                    setBusy({ label: "Submitting proof…" });
                    await action.mutate(
                      `/api/commitments/${clip.taskId}/proof`,
                      "POST",
                      { mediaIds: [mediaId], note },
                    );
                    setSubmitted(true);
                    setPanel(null);
                  }),
                )
              }
            />
          )}
        </Sheet>
      )}
    </View>
  );
}

type Option<V extends string> = { value: V; label: string };
function Choices<V extends string>({
  value,
  options,
  choose,
}: {
  value: V;
  options: readonly Option<V>[];
  choose: (value: V) => void;
}) {
  const accent = useAccent();
  return (
    <View accessibilityRole="radiogroup" style={styles.choices}>
      {options.map((item) => {
        const on = item.value === value;
        return (
          <Pressable
            key={item.value}
            accessibilityRole="radio"
            accessibilityLabel={item.label}
            accessibilityState={{ checked: on }}
            onPress={() => choose(item.value)}
            style={({ pressed }) => [
              styles.choice,
              { backgroundColor: on ? accent : pressed ? c.raised : c.card },
            ]}
          >
            <T
              size={13}
              weight="600"
              color={on ? c.onAccent : c.text}
              lines={1}
            >
              {item.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
function Timing({ meta, update }: { meta: TimelapseMeta; update: Update }) {
  const { spec, summary } = meta;
  const seconds = outputSeconds(spec, summary.activeSeconds);
  const byLength = spec.lengthMode === "fit";
  const options = byLength
    ? lengthChoices(summary.activeSeconds, spec.targetSeconds)
    : speedChoices(summary.activeSeconds, spec.speed);
  return (
    <View style={{ gap: 10 }}>
      <Choices<EditSpec["lengthMode"]>
        value={spec.lengthMode}
        options={[
          { value: "fit", label: "Length" },
          { value: "speed", label: "Speed" },
        ]}
        choose={(lengthMode) => update({ lengthMode })}
      />
      {options.options.length > 1 && (
        <Choices
          {...options}
          choose={(value) =>
            update(
              byLength
                ? { targetSeconds: Number(value) }
                : { speed: Number(value) },
            )
          }
        />
      )}
      <T color={c.muted} size={13} style={{ textAlign: "center" }}>
        {options.options.length === 1
          ? "One second is the shortest export."
          : `${formatDuration(summary.activeSeconds)} recorded · ${formatDuration(seconds)} video`}
      </T>
    </View>
  );
}

function StylePanel({ spec, update }: { spec: EditSpec; update: Update }) {
  return (
    <View style={{ gap: 10 }}>
      <Choices<EditSpec["style"]>
        value={spec.style}
        options={looks}
        choose={(style) => update({ style })}
      />
      {spec.style !== "none" && (
        <>
          <View style={[layout.row, { gap: 16 }]}>
            <View style={layout.flex}>
              <Choices<EditSpec["position"]>
                value={spec.position}
                options={[
                  { value: "top", label: "Top" },
                  { value: "bottom", label: "Bottom" },
                ]}
                choose={(position) => update({ position })}
              />
            </View>
            <View style={layout.flex}>
              <Choices<EditSpec["tint"]>
                value={spec.tint}
                options={[
                  { value: "dark", label: "White" },
                  { value: "light", label: "Black" },
                ]}
                choose={(tint) => update({ tint })}
              />
            </View>
          </View>
          {spec.showTime && (
            <Choices<EditSpec["timeMode"]>
              value={spec.timeMode}
              options={[
                { value: "final", label: "Total time" },
                { value: "live", label: "Count up" },
              ]}
              choose={(timeMode) => update({ timeMode })}
            />
          )}
        </>
      )}
    </View>
  );
}

function Labels({ spec, update }: { spec: EditSpec; update: Update }) {
  const toggles = [
    ["showTime", "Time"],
    ["showFocus", "Focus"],
    ["showDate", "Date"],
    ["showRange", "Start and end times"],
    ["showCircle", "Circle"],
  ] as const;
  if (spec.style === "none")
    return (
      <Empty
        icon={ListVideo}
        title="Labels are off"
        action={
          <Button
            label="Show labels"
            onPress={() => update({ style: "minimal", showTime: true })}
          />
        }
      />
    );
  return (
    <>
      <Field
        label="Focus label"
        placeholder="Homework"
        maxLength={60}
        value={spec.focus}
        onChangeText={(focus) => update({ focus, showFocus: true })}
      />
      <Card list>
        {toggles.map(([key, label]) => (
          <Row
            key={key}
            title={label}
            right={
              <Toggle
                label={label}
                value={spec[key]}
                onValueChange={(value) => update({ [key]: value })}
              />
            }
          />
        ))}
      </Card>
      {spec.showCircle && (
        <Field
          label="Circle name"
          maxLength={60}
          value={spec.circle}
          onChangeText={(circle) => update({ circle })}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingBottom: 10,
    paddingTop: 4,
    gap: 8,
  },
  title: { flex: 1, alignItems: "center", gap: 1 },
  controls: { paddingHorizontal: 16, paddingBottom: 6, gap: 12 },
  column: {
    flex: 1,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: c.line,
    paddingTop: 8,
  },
  tools: { flexDirection: "row", gap: 4 },
  tool: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 62,
    gap: 5,
    borderRadius: 16,
  },
  options: { paddingBottom: 4, paddingTop: 2 },
  choices: { flexDirection: "row", gap: 5, flexWrap: "wrap" },
  choice: {
    flex: 1,
    minWidth: 48,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 13,
    paddingHorizontal: 3,
  },
  progress: {
    height: 48,
    borderRadius: 15,
    justifyContent: "center",
    backgroundColor: c.card,
  },
});
