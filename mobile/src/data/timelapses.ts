import { Directory, File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import {
  type EditSpec,
  type ExportResult,
  type RecordingSummary,
  Timelapse,
} from "../../modules/pickle-timelapse";
import { uploadFile } from "./attachments";
import { outputSeconds } from "./capture";

export type { EditSpec };

/** Recording and editing need the native iOS module. */
export const timelapseSupported = Platform.OS === "ios" && Timelapse != null;

export type TimelapseMeta = {
  id: string;
  createdAt: number;
  summary: RecordingSummary;
  spec: EditSpec;
  /** The task the session was recorded for, if any. */
  taskId?: string;
  circleId?: string;
  export?: ExportResult & { specKey: string; savedToPhotos?: boolean };
  /** Rebuilt from a session that never finished, such as after a crash. */
  recovered?: boolean;
};

export type CaptureDensity = "detailed" | "standard" | "light";
/** Seconds between frames when a session starts. It doubles every 1,200 frames. */
export const densityInterval: Record<CaptureDensity, number> = {
  detailed: 0.25,
  standard: 0.5,
  light: 1,
};
export const framesPerStage = 1200;

export type RecorderPrefs = {
  cameraId: string | null;
  density: CaptureDensity;
  dim: boolean;
  goalMinutes: number;
  stopAtGoal: boolean;
  lockExposure: boolean;
};

const root = () => new Directory(Paths.document, "timelapses");
const folder = (id: string) => new Directory(root(), id);
const metaFile = (id: string) => new File(folder(id), "meta.json");
const prefsFile = () => new File(root(), "prefs.json");

/**
 * Chosen for everyone rather than offered as settings: full resolution, a
 * shape that follows how the phone was held, and the smoothest frame rate
 * the session supports.
 */
const locked = { aspect: "auto", resolution: "max", fps: 0 } as const;
const withLocked = (spec: EditSpec): EditSpec => ({ ...spec, ...locked });

export const defaultSpec: EditSpec = {
  ...locked,
  lengthMode: "fit",
  targetSeconds: 15,
  speed: 120,
  style: "glass",
  position: "top",
  tint: "dark",
  timeMode: "final",
  showTime: true,
  showFocus: true,
  showRange: true,
  showDate: true,
  showCircle: false,
  focus: "",
  circle: "",
};

export const defaultRecorderPrefs: RecorderPrefs = {
  cameraId: null,
  density: "standard",
  dim: true,
  goalMinutes: 0,
  stopAtGoal: false,
  lockExposure: true,
};

function ensureRoot() {
  const dir = root();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

async function readJson<T>(file: File): Promise<T | null> {
  try {
    return file.exists ? (JSON.parse(await file.text()) as T) : null;
  } catch {
    return null;
  }
}

/** Last-used look and recorder settings, so each session starts the same way. */
export async function loadPrefs() {
  const saved = await readJson<{
    spec?: Partial<EditSpec>;
    recorder?: Partial<RecorderPrefs>;
  }>(prefsFile());
  return {
    spec: withLocked({
      ...defaultSpec,
      ...saved?.spec,
      focus: "",
      circle: "",
    }),
    recorder: { ...defaultRecorderPrefs, ...saved?.recorder },
  };
}

export async function savePrefs(update: {
  spec?: EditSpec;
  recorder?: RecorderPrefs;
}) {
  ensureRoot();
  const file = prefsFile();
  // Use one synchronous read-modify-write for this tiny preferences file.
  // Edits made while typing must land in order.
  let current: object = {};
  try {
    if (file.exists) current = JSON.parse(file.textSync());
  } catch {}
  file.write(JSON.stringify({ ...current, ...update }));
}

export function newSession() {
  ensureRoot();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const dir = folder(id);
  dir.create({ intermediates: true, idempotent: true });
  return { id, uri: dir.uri };
}

export const sessionUri = (id: string) => folder(id).uri;
export const thumbnailUri = (id: string) =>
  new File(folder(id), "thumbnail.jpg").uri;

/** What a session was set up with, kept in case it never finishes. */
type Draft = Pick<TimelapseMeta, "spec" | "taskId" | "circleId">;
export function saveDraft(id: string, draft: Draft) {
  new File(folder(id), "draft.json").write(JSON.stringify(draft));
}

export function saveMeta(meta: TimelapseMeta) {
  metaFile(meta.id).write(JSON.stringify(meta));
}

export async function getTimelapse(id: string): Promise<TimelapseMeta | null> {
  if (!/^[a-z0-9]+-[a-z0-9]+$/i.test(id)) return null;
  const meta = await readJson<TimelapseMeta>(metaFile(id));
  if (meta?.id !== id || !meta.summary || !(meta.summary.frames >= 2))
    return null;
  // iOS can change the app container path on an update. Resolve exports
  // relative to this session, just like the master and thumbnail.
  const uri = meta.export?.uri;
  const name = typeof uri === "string" ? uri.split("/").at(-1) : undefined;
  const exported =
    meta.export && name && /^timelapse-\d+\.mp4$/.test(name)
      ? { ...meta.export, uri: new File(folder(id), name).uri }
      : undefined;
  return {
    ...meta,
    export: exported,
    spec: withLocked({ ...defaultSpec, ...meta.spec }),
  };
}

/** Every saved timelapse, newest first. Unfinished sessions are recovered. */
export async function listTimelapses() {
  if (!Timelapse) return [];
  const dir = ensureRoot();
  const items: TimelapseMeta[] = [];
  for (const entry of dir.list()) {
    if (!(entry instanceof Directory)) continue;
    const id = entry.name;
    let meta = await getTimelapse(id);
    if (!meta && new File(entry, "timeline.json").exists) {
      try {
        const summary = await Timelapse.recoverSession(entry.uri);
        if (summary.frames >= 2) {
          const draft = await readJson<Draft>(new File(entry, "draft.json"));
          meta = {
            id,
            createdAt: summary.startedAt,
            summary,
            spec: draft?.spec ?? (await loadPrefs()).spec,
            taskId: draft?.taskId,
            circleId: draft?.circleId,
            recovered: true,
          };
          saveMeta(meta);
        }
      } catch {
        // Not enough of the master survived to use.
      }
    }
    if (meta) items.push(meta);
  }
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteTimelapse(id: string) {
  const dir = folder(id);
  if (dir.exists) dir.delete();
}

/** Bytes on disk for a timelapse: master, export and previews. */
export function storageBytes(id: string) {
  try {
    return folder(id).size ?? 0;
  } catch {
    return 0;
  }
}

export function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const specKey = (spec: EditSpec) =>
  JSON.stringify(Object.entries(spec).sort(([a], [b]) => a.localeCompare(b)));

export const exportIsCurrent = (meta: TimelapseMeta) =>
  !!meta.export &&
  meta.export.specKey === specKey(meta.spec) &&
  // Old exports may have stretched the recording. Allow one frame of rounding.
  Math.abs(
    meta.export.duration - outputSeconds(meta.spec, meta.summary.activeSeconds),
  ) <=
    1 / 30 &&
  new File(meta.export.uri).exists;

/** Renders the video for the current look, unless that file already exists. */
export async function ensureExport(
  meta: TimelapseMeta,
  onProgress?: (progress: number) => void,
) {
  if (!Timelapse) throw new Error("Timelapses need the iOS app.");
  if (exportIsCurrent(meta) && meta.export) return meta;
  const output = new File(folder(meta.id), `timelapse-${Date.now()}.mp4`);
  const subscription = onProgress
    ? Timelapse.addListener("onExportProgress", (event) =>
        onProgress(event.progress),
      )
    : null;
  try {
    const result = await Timelapse.exportVideo(
      folder(meta.id).uri,
      meta.spec,
      output.uri,
    );

    const next: TimelapseMeta = {
      ...meta,
      export: { ...result, specKey: specKey(meta.spec) },
    };
    saveMeta(next);
    if (meta.export?.uri && meta.export.uri !== result.uri) {
      // A failed cleanup must not hide a successful render.
      try {
        const old = new File(meta.export.uri);
        if (old.exists) old.delete();
      } catch {}
    }
    return next;
  } finally {
    subscription?.remove();
  }
}

export async function saveToPhotos(
  meta: TimelapseMeta,
  onProgress?: (progress: number) => void,
) {
  if (!Timelapse) throw new Error("Timelapses need the iOS app.");
  const next = await ensureExport(meta, onProgress);
  if (!next.export) throw new Error("The export is missing.");
  await Timelapse.saveToPhotos(next.export.uri);
  const saved: TimelapseMeta = {
    ...next,
    export: { ...next.export, savedToPhotos: true },
  };
  saveMeta(saved);
  return saved;
}

/** Exports if needed, then uploads with the session for the in-app badge. */
export async function uploadTimelapse(
  circle: string,
  meta: TimelapseMeta,
  onStatus?: (label: string) => void,
) {
  const next = await ensureExport(meta, (progress) =>
    onStatus?.(`Rendering ${Math.round(progress * 100)}%…`),
  );
  if (!next.export) throw new Error("The export is missing.");
  onStatus?.("Uploading timelapse…");
  const { startedAt, endedAt, activeSeconds } = next.summary;
  const id = await uploadFile(circle, new File(next.export.uri), "video/mp4", {
    startedAt: Math.round(startedAt),
    endedAt: Math.max(Math.round(endedAt), Math.round(startedAt) + 1),
    activeSeconds: Math.max(0.1, activeSeconds),
  });
  return { id, meta: next };
}

/** A small plain frame for lists, made once per timelapse. */
export async function ensureThumbnail(meta: TimelapseMeta) {
  const file = new File(folder(meta.id), "thumbnail.jpg");
  if (file.exists || !Timelapse) return file.uri;
  await Timelapse.renderPreview(
    folder(meta.id).uri,
    { ...meta.spec, style: "none", aspect: "4:5" },
    0.6,
    480,
    file.uri,
  );
  return file.uri;
}

/** The editor's still preview at one point in the finished video. */
export async function renderEditorPreview(
  id: string,
  spec: EditSpec,
  fraction: number,
) {
  if (!Timelapse) throw new Error("Timelapses need the iOS app.");
  const file = new File(
    Paths.cache,
    `timelapse-preview-${id}-${Date.now()}.jpg`,
  );
  const result = await Timelapse.renderPreview(
    folder(id).uri,
    spec,
    fraction,
    1080,
    file.uri,
  );
  return result;
}
