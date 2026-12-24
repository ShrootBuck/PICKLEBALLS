import { File } from "expo-file-system";
import { router, useFocusEffect } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  Film,
  Images,
  Play,
  Timer,
  Trash2,
  Upload,
  Video,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  useWindowDimensions,
  View,
} from "react-native";
import type { SocialTask } from "../../../lib/social-types";
import { canSubmitProof } from "../../../lib/task-policy";
import { formatDuration, lengthChoices, outputSeconds } from "../data/capture";
import { useAction, useApp, useResource } from "../data/state";
import {
  deleteTimelapse,
  type EditSpec,
  ensureExport,
  ensureThumbnail,
  exportIsCurrent,
  formatBytes,
  getTimelapse,
  listTimelapses,
  renderEditorPreview,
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
  Tabs,
  Toggle,
} from "../ui/kit";
import { Recorder } from "./recorder";

const message = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

// MARK: Editor

const positions = { start: 0, middle: 0.5, end: 1 } as const;
type Panel = "length" | "style" | "labels" | "info";
const panels: { label: string; value: Panel }[] = [
  { label: "Length", value: "length" },
  { label: "Style", value: "style" },
  { label: "Labels", value: "labels" },
  { label: "Info", value: "info" },
];

function releasePreview(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Temporary images may have already been evicted.
  }
}

export function TimelapseEditor({ id }: { id: string }) {
  const { circle } = useApp();
  const { width, height } = useWindowDimensions();
  const action = useAction();
  const [meta, setMeta] = useState<TimelapseMeta | null>();
  const [preview, setPreview] = useState<{
    uri: string;
    width: number;
    height: number;
  }>();
  const [rendering, setRendering] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [position, setPosition] = useState<keyof typeof positions>("end");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [playing, setPlaying] = useState(false);
  const [note, setNote] = useState("");
  const [panel, setPanel] = useState<Panel>("length");
  const [proof, setProof] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const locked = useRef(false);
  const spec = meta?.spec;
  const task = useResource<{ mine: boolean; task: SocialTask }>(
    meta?.taskId && (!meta.circleId || circle?.id === meta.circleId)
      ? `/api/mobile/task?id=${encodeURIComponent(meta.taskId)}`
      : null,
  );
  useEffect(() => {
    let live = true;
    void getTimelapse(id)
      .then((value) => {
        if (live) setMeta(value);
      })
      .catch(() => {
        if (live) setMeta(null);
      });
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    if (!spec) return;
    let live = true;
    const timer = setTimeout(async () => {
      setRendering(true);
      setPreviewError("");
      try {
        const next = await renderEditorPreview(id, spec, positions[position]);
        if (live) setPreview(next);
        else releasePreview(next.uri);
      } catch (e) {
        if (live) setPreviewError(message(e, "Couldn't draw this frame."));
      } finally {
        if (live) setRendering(false);
      }
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, spec, position]);
  useEffect(
    () => () => {
      if (preview) releasePreview(preview.uri);
    },
    [preview],
  );

  if (meta === undefined) return <Loading />;
  if (!meta || !spec)
    return (
      <Empty
        icon={Film}
        title="Timelapse not found"
        detail="It may have been deleted from this device."
        action={
          <Button label="View library" onPress={() => go("/timelapses")} />
        }
      />
    );

  const update = (patch: Partial<EditSpec>) => {
    if (locked.current) return;
    const next = { ...spec, ...patch };
    const saved = { ...meta, spec: next };
    setDone("");
    setError("");
    try {
      saveMeta(saved);
      setMeta(saved);
      void savePrefs({ spec: next }).catch(() =>
        setError("Couldn't save defaults for future recordings."),
      );
    } catch (e) {
      setError(message(e, "Couldn't save changes."));
    }
  };
  const run = async (work: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy("Preparing video…");
    setError("");
    setDone("");
    try {
      await work();
    } catch (e) {
      setError(message(e, "The video couldn't be rendered."));
    } finally {
      locked.current = false;
      setBusy("");
    }
  };
  const progress = (value: number) =>
    setBusy(`Rendering ${Math.round(value * 100)}%`);
  const length = outputSeconds(spec, meta.summary.activeSeconds);
  const lengths = lengthChoices(meta.summary.activeSeconds, spec.targetSeconds);
  const ready = exportIsCurrent(meta);
  const saved = ready && meta.export?.savedToPhotos;
  const wide = width >= 760;
  const ratio = preview
    ? preview.width / preview.height
    : meta.summary.width > meta.summary.height
      ? 16 / 9
      : 9 / 16;
  const showProof =
    meta.taskId &&
    task.data?.mine &&
    canSubmitProof({
      ...task.data.task,
      dueAt: new Date(task.data.task.dueAt),
      proofSubmittedAt: task.data.task.proofSubmittedAt
        ? new Date(task.data.task.proofSubmittedAt)
        : null,
    }) &&
    (!task.data.task.proof ||
      task.data.task.proof.reviewStatus === "CHALLENGED");
  return (
    <>
      <View style={{ flexDirection: wide ? "row" : "column", gap: 16 }}>
        <View style={{ gap: 12, width: wide ? 290 : undefined }}>
          <View
            style={{
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 20,
              overflow: "hidden",
              backgroundColor: "#08070b",
              minHeight: 160,
            }}
          >
            <View
              style={{
                ...frame(
                  ratio,
                  wide ? 290 : width - 36,
                  Math.max(200, Math.min(490, height * (wide ? 0.58 : 0.36))),
                ),
              }}
            >
              {preview && (
                <Image
                  accessibilityLabel="Timelapse preview"
                  source={{ uri: preview.uri }}
                  resizeMode="contain"
                  style={{ width: "100%", height: "100%" }}
                />
              )}
            </View>
            {(rendering || (!preview && !previewError)) && (
              <ActivityIndicator
                size="small"
                color="#fff"
                style={{ position: "absolute", top: 14, left: 14 }}
              />
            )}
          </View>
          <Notice message={previewError} />
          <Segmented
            value={position}
            onChange={setPosition}
            options={[
              { value: "start", label: "Start" },
              { value: "middle", label: "Middle" },
              { value: "end", label: "End" },
            ]}
          />
          <View style={layout.row}>
            <Button
              icon={Play}
              label="Play"
              disabled={!!busy}
              onPress={() =>
                run(async () => {
                  setMeta(await ensureExport(meta, progress));
                  setPlaying(true);
                })
              }
            />
            <View style={layout.flex}>
              <Button
                full
                kind="primary"
                icon={Images}
                label={saved ? "Saved" : "Save to Photos"}
                disabled={!!busy || saved}
                onPress={() =>
                  run(async () => {
                    setMeta(await saveToPhotos(meta, progress));
                    setDone("Saved to Photos.");
                  })
                }
              />
            </View>
          </View>
          {busy ? (
            <View style={layout.row}>
              <ActivityIndicator color={c.muted} />
              <T color={c.muted}>{busy}</T>
            </View>
          ) : null}
          <Notice message={error} />
          {done ? (
            <T size={14} color={c.mint}>
              {done}
            </T>
          ) : null}
          {showProof && !submitted && (
            <Button
              full
              icon={Upload}
              label="Use as proof"
              disabled={!!busy}
              onPress={() => setProof(true)}
            />
          )}
          {task.error && <Notice message={task.error} />}
          {meta.taskId && meta.circleId && meta.circleId !== circle?.id && (
            <T color={c.muted}>
              Switch to the original circle to submit this as proof.
            </T>
          )}
        </View>
        <View
          style={{ flex: wide ? 1 : undefined, gap: 12 }}
          pointerEvents={busy ? "none" : "auto"}
        >
          <Tabs fill options={panels} value={panel} onChange={setPanel} />

          {panel === "length" && (
            <Section
              title={`${formatDuration(length)} video`}
              detail={`${formatDuration(meta.summary.activeSeconds)} recorded · ${meta.summary.frames} frames`}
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
                    {...lengths}
                    onChange={(value) =>
                      update({ targetSeconds: Number(value) })
                    }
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
          )}
          {panel === "style" && (
            <View>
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
            </View>
          )}
          {panel === "labels" &&
            (spec.style === "none" ? (
              <Empty
                title="No overlay"
                detail="Choose a style to add labels."
                action={
                  <Button
                    label="Choose style"
                    onPress={() => setPanel("style")}
                  />
                }
              />
            ) : (
              <View style={{ gap: 12 }}>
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
              </View>
            ))}
          {panel === "info" && (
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
                <Row
                  title="On this phone"
                  detail={formatBytes(storageBytes(id))}
                />
              </Card>
              {meta.recovered && (
                <T size={12} color={c.muted}>
                  Recovered from an interrupted session. The last frames may be
                  missing.
                </T>
              )}
              <T size={12} color={c.muted}>
                To share it in a check-in or comment, tap Timelapse when adding
                photos.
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
                          try {
                            deleteTimelapse(id);
                          } catch {
                            setError("Couldn't delete this recording.");
                            return;
                          }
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
          )}
        </View>
      </View>
      {proof && showProof && (
        <Sheet
          title="Submit proof"
          close={() => {
            if (!busy) setProof(false);
          }}
        >
          <T size={18} weight="600">
            {task.data?.task.title}
          </T>
          <T color={c.muted}>Share this video with {circle?.name}.</T>
          <Field
            label="Note (optional)"
            multiline
            maxLength={500}
            value={note}
            onChangeText={setNote}
          />
          <Notice message={action.error || error} />
          <Button
            full
            icon={Upload}
            kind="primary"
            label={busy || "Submit proof"}
            disabled={!!busy || action.busy}
            onPress={() =>
              action.run(async () => {
                if (!circle || !meta.taskId || locked.current) return;
                locked.current = true;
                setBusy("Preparing video…");
                setError("");
                try {
                  const uploaded = await uploadTimelapse(
                    circle.id,
                    meta,
                    setBusy,
                  );
                  setMeta(uploaded.meta);
                  await action.mutate(
                    `/api/commitments/${meta.taskId}/proof`,
                    "POST",
                    { mediaIds: [uploaded.id], note },
                  );
                  setSubmitted(true);
                  setProof(false);
                  setDone("Proof submitted. It will appear after processing.");
                } finally {
                  setBusy("");
                  locked.current = false;
                }
              })
            }
          />
        </Sheet>
      )}
      {playing && meta.export && (
        <Sheet title="Timelapse" close={() => setPlaying(false)}>
          <LocalVideo
            uri={meta.export.uri}
            ratio={meta.export.width / meta.export.height}
          />
          <T size={12} color={c.muted} style={{ textAlign: "center" }}>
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
        maxHeight: 560,
        alignSelf: "center",
        borderRadius: radius.control,
      }}
    />
  );
}

// MARK: Library

export function TimelapseLibrary() {
  const [items, setItems] = useState<TimelapseMeta[]>();
  const [failed, setFailed] = useState(false);
  // Refresh when returning from the recorder or editor.
  useFocusEffect(
    useCallback(() => {
      let live = true;
      setFailed(false);
      void listTimelapses()
        .then((value) => {
          if (live) setItems(value);
        })
        .catch(() => {
          if (live) setFailed(true);
        });
      return () => {
        live = false;
      };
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
      {failed ? (
        <Notice message="Couldn't load this device’s recordings." />
      ) : !items ? (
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
        meta.export?.savedToPhotos && exportIsCurrent(meta) ? (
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
  recording,
}: {
  disabled?: boolean;
  onAttach: (id: string) => void;
  compact?: boolean;
  recording?: { task: SocialTask; closeEmptyDraft?: () => void };
}) {
  const { circle } = useApp();
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState(false);
  const [items, setItems] = useState<TimelapseMeta[]>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  if (!timelapseSupported) return null;
  function reload() {
    setItems(undefined);
    void listTimelapses()
      .then(setItems)
      .catch(() => {
        setOpen(false);
        setError("Couldn't load your recordings.");
      });
  }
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
          reload();
        }}
      />
      <Notice message={error} />
      {open && (
        <Sheet title="Timelapse" close={() => setOpen(false)}>
          <Button
            full
            kind="primary"
            icon={Video}
            label="Record a timelapse"
            onPress={() => {
              // Only an empty task sheet can safely be replaced by the editor.
              // Keep a populated composer mounted underneath the camera.
              if (recording?.closeEmptyDraft) {
                const { id, title } = recording.task;
                recording.closeEmptyDraft();
                go(
                  `/timelapse/record?task=${encodeURIComponent(id)}&focus=${encodeURIComponent(title)}`,
                );
              } else setRecord(true);
            }}
          />
          {!items ? (
            <Loading />
          ) : items.length ? (
            <Section title="Attach a saved video">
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
            </Section>
          ) : (
            <Empty
              icon={Film}
              title="No timelapses yet"
              detail="Your saved recordings will appear here."
            />
          )}
          {record && (
            <Modal visible presentationStyle="fullScreen" animationType="slide">
              <Recorder
                initialFocus={recording?.task.title}
                taskId={recording?.task.id}
                onExit={(saved) => {
                  setRecord(false);
                  if (saved) reload();
                }}
              />
            </Modal>
          )}
        </Sheet>
      )}
    </>
  );
}
