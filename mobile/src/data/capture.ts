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

/** Fit the final crop without letterboxing inside the camera surface. */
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

export function clock(seconds: number) {
  const total = Math.floor(Math.max(0, seconds));
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${hours ? `${hours}:${pad(minutes % 60)}` : minutes}:${pad(total % 60)}`;
}

/** Keep old preferences selectable, but group equally fast one-second exports
 * and equally slow ten-minute exports. Never label a capped result as 600×. */
export function speedChoices(activeSeconds: number, speed: number) {
  const presets =
    activeSeconds <= 30
      ? [1, 2, 3, 5, 10, 15, 30]
      : [5, 10, 30, 60, 120, 300, 600];
  const choices = new Map<string, { value: string; label: string }>();
  const duration = (factor: number) =>
    formatDuration(
      outputSeconds(
        { lengthMode: "speed", speed: factor, targetSeconds: 1 },
        activeSeconds,
      ),
    );
  for (const factor of [...presets, speed].sort((a, b) => a - b)) {
    const key = duration(factor);
    if (choices.has(key)) continue;
    const seconds = activeSeconds / factor;
    choices.set(key, {
      value: String(factor),
      label: seconds < 1 ? "Max" : seconds > 600 ? "10 min" : `${factor}×`,
    });
  }
  const options = [...choices.values()];
  return {
    value: choices.get(duration(speed))?.value ?? String(speed),
    options,
  };
}

/** Avoid letting a sparse test clip play like a slideshow by default. */
export function startingSpec(spec: EditSpec, frames: number) {
  if (spec.lengthMode !== "fit") return spec;
  const limit = Math.max(1, Math.floor(frames / 15));
  const targetSeconds =
    [60, 30, 15, 10, 5, 3, 2, 1].find(
      (s) => s <= limit && s <= spec.targetSeconds,
    ) ?? 1;
  return { ...spec, targetSeconds };
}
