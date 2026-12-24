import {
  type EventSubscription,
  requireNativeView,
  requireOptionalNativeModule,
} from "expo";
import type { ComponentType } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

export type Camera = {
  id: string;
  label: string;
  position: "front" | "back";
  minZoom: number;
  maxZoom: number;
};

export type PreviewInfo = {
  cameraId: string;
  /** Upright size for a portrait screen. */
  width: number;
  height: number;
  zoom: number;
};

export type RecorderStatus = {
  sessionId?: string | null;
  state: "idle" | "previewing" | "recording" | "paused";
  frames: number;
  activeSeconds: number;
  /** Seconds between kept frames right now. */
  interval: number;
  /** The app is in the background or another app has the camera. */
  interrupted: boolean;
  error?: string | null;
};

export type RecordingSummary = {
  frames: number;
  activeSeconds: number;
  startedAt: number;
  endedAt: number;
  width: number;
  height: number;
  camera: string;
  finished: boolean;
};

/** Everything that can change after recording. */
export type EditSpec = {
  /** "auto" is 9:16 for an upright phone, 16:9 for one held sideways. */
  aspect: "auto" | "original" | "9:16" | "4:5" | "1:1" | "16:9";
  resolution: "max" | "2160" | "1080";
  /** 0 picks 60 or 30 from how many frames the session has. */
  fps: number;
  lengthMode: "fit" | "speed";
  targetSeconds: number;
  speed: number;
  style: "glass" | "pill" | "minimal" | "bold" | "none";
  position: "top" | "bottom";
  tint: "dark" | "light";
  timeMode: "final" | "live";
  showTime: boolean;
  showFocus: boolean;
  showRange: boolean;
  showDate: boolean;
  showCircle: boolean;
  focus: string;
  circle: string;
};

export type ExportResult = {
  uri: string;
  width: number;
  height: number;
  duration: number;
  sizeBytes: number;
};

export type Native = {
  isSimulator: boolean;
  requestPermission(): Promise<boolean>;
  getCameras(): Camera[];
  startPreview(cameraId: string | null): Promise<PreviewInfo>;
  stopPreview(): Promise<void>;
  setZoom(factor: number): void;
  setLocks(exposure: boolean, focus: boolean): void;
  focusAt(x: number, y: number): Promise<void>;
  startRecording(
    directory: string,
    baseInterval: number,
    stageFrames: number,
  ): Promise<void>;
  setPaused(paused: boolean): Promise<void>;
  stopRecording(): Promise<RecordingSummary>;
  cancelRecording(): Promise<void>;
  setDimmed(dimmed: boolean): void;
  /** Closes a session that never finished, keeping the frames that were saved. */
  recoverSession(directory: string): Promise<RecordingSummary>;
  renderPreview(
    directory: string,
    spec: EditSpec,
    fraction: number,
    maxEdge: number,
    output: string,
  ): Promise<{ uri: string; width: number; height: number }>;
  exportVideo(
    directory: string,
    spec: EditSpec,
    output: string,
  ): Promise<ExportResult>;
  cancelExport(): void;
  saveToPhotos(uri: string): Promise<void>;
  addListener(
    event: "onStatus",
    listener: (status: RecorderStatus) => void,
  ): EventSubscription;
  addListener(
    event: "onExportProgress",
    listener: (event: { progress: number }) => void,
  ): EventSubscription;
};

/** Present only in iOS builds that include this module. */
export const Timelapse = requireOptionalNativeModule<Native>("PickleTimelapse");

let preview: ComponentType<ViewProps> | null = null;
/** The live camera image. Only call when `Timelapse` exists. */
export function previewView() {
  preview ??= requireNativeView<ViewProps>("PickleTimelapse");
  return preview;
}

type PlayerProps = ViewProps & {
  directory: string;
  spec: EditSpec;
  fraction: number;
  onReady: () => void;
  onFailure: (event: NativeSyntheticEvent<{ message: string }>) => void;
};

export const TimelapsePlayer = Timelapse
  ? requireNativeView<PlayerProps>("PickleTimelapse", "TimelapsePlayerView")
  : null;
