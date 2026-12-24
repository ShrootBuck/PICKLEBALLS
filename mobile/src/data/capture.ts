import { formatTimelapseDuration } from "../../../lib/timelapse-policy";
import type { EditSpec } from "../../modules/pickle-timelapse";

export function formatDuration(seconds: number) {
  const rounded = Math.round(seconds * 10) / 10;
  return rounded < 60
    ? `${rounded}s`
    : formatTimelapseDuration(Math.round(rounded));
}

/** Collapse presets longer than the recording into a single full-length option. */
export function lengthChoices(activeSeconds: number, targetSeconds: number) {
  const limit = Math.max(1, activeSeconds);
  const presets = limit < 10 ? [1, 2, 3, 5] : [5, 10, 15, 30, 60];
  const lengths = presets.filter((seconds) => seconds < limit);
  const full = [1, 2, 3, 5, 10, 15, 30, 60].find((value) => value >= limit);
  if (full) lengths.push(full);
  const selected = full && targetSeconds >= limit ? full : targetSeconds;
  // Shorter presets can carry over from a previous session.
  if (!lengths.includes(selected)) lengths.push(selected);
  return {
    value: String(selected),
    options: lengths
      .sort((a, b) => a - b)
      .map((seconds) => ({
        value: String(seconds),
        label: seconds === full ? "Full" : `${seconds}s`,
      })),
  };
}

/** Match TimelapseRenderer, including the encoder's one second minimum. */
export function outputSeconds(
  spec: Pick<EditSpec, "lengthMode" | "targetSeconds" | "speed">,
  activeSeconds: number,
) {
  const target =
    spec.lengthMode === "speed"
      ? activeSeconds / Math.max(1, spec.speed)
      : spec.targetSeconds;
  return Math.max(1, Math.min(600, target, activeSeconds));
}

/** Fit the entire sensor, then shade the crop that is actually exported. */
export function viewfinder(
  width: number,
  height: number,
  portraitRatio: number,
  landscape: boolean,
) {
  const aspect = landscape ? 1 / portraitRatio : portraitRatio;
  const w = Math.max(0, Math.min(width, height * aspect));
  return { width: w, height: w / aspect };
}

export function shouldDim(
  status: { state: string; interrupted: boolean; error?: string | null } | null,
) {
  return status?.state === "recording" && !status.interrupted && !status.error;
}
