import { spawn } from "node:child_process";
import { setPriority } from "node:os";
import sharp from "sharp";

export type VideoInfo = {
  duration: number;
  width: number;
  height: number;
  hdr: boolean;
  fps: number;
};
export const networkArgs = [
  "-format_whitelist",
  "mov,matroska,webm,avi,mpeg,mpegts",
  "-protocol_whitelist",
  "file,http,https,tcp,tls,crypto",
  "-rw_timeout",
  "60000000",
];

// Encoding may use every core, so it runs below the rest of the worker and yields
// to notifications and other jobs whenever they need CPU.
function background<T extends { pid?: number }>(child: T) {
  try {
    if (child.pid) setPriority(child.pid, 10);
  } catch {
    // The process already exited or the platform refuses; priority is optional.
  }
  return child;
}

// Keep subprocess diagnostics out of task logs: input URLs carry storage credentials.
export function processExit(child: ReturnType<typeof spawn>, label: string) {
  return new Promise<void>((resolve, reject) => {
    child.once("error", () => reject(new Error(`${label} could not start.`)));
    child.once("close", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              `${label} failed. The video may be damaged or unsupported.`,
            ),
          ),
    );
  });
}

export async function probeVideo(
  input: string,
  signal?: AbortSignal,
): Promise<VideoInfo> {
  const child = spawn(
    /*turbopackIgnore: true*/ process.env.FFPROBE_PATH || "ffprobe",
    [
      "-v",
      "error",
      ...networkArgs,
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      input,
    ],
    { stdio: ["ignore", "pipe", "ignore"], signal },
  );
  const done = processExit(child, "Video inspection");
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
    if (output.length > 1024 * 1024) child.kill("SIGKILL");
  });
  await done;
  const data = JSON.parse(output);
  const stream = data.streams?.find(
    (s: { codec_type?: string; disposition?: { attached_pic?: number } }) =>
      s.codec_type === "video" && !s.disposition?.attached_pic,
  );
  const duration = Number(data.format?.duration ?? stream?.duration);
  if (
    !stream ||
    !(stream.width > 0) ||
    !(stream.height > 0) ||
    !(duration > 0) ||
    !Number.isFinite(duration)
  )
    throw new Error("Could not read a playable video and its duration.");
  const [num, den] = String(stream.avg_frame_rate || "30/1")
    .split("/")
    .map(Number);
  return {
    duration,
    width: stream.width,
    height: stream.height,
    hdr: ["smpte2084", "arib-std-b67"].includes(stream.color_transfer),
    fps: num / den || 30,
  };
}

export function videoFilters(info: VideoInfo) {
  const filters = [];
  if (info.hdr)
    filters.push(
      "zscale=t=linear:npl=100",
      "format=gbrpf32le",
      "zscale=p=bt709",
      "tonemap=tonemap=hable:desat=0",
      "zscale=t=bt709:m=bt709:r=tv",
    );
  // FFmpeg autorotates before filtering. Square pixels and even dimensions are
  // required for browser-compatible 4:2:0 H.264; resolution is otherwise kept.
  filters.push(
    "scale=w=trunc(iw*sar/2)*2:h=trunc(ih/2)*2",
    "setsar=1",
    "format=yuv420p",
  );
  return filters.join(",");
}

export type Rendition = { short: number };

// Quality comes first, then file size, then encoding time. CRF sets the
// quality every frame aims for; the slow preset spends more time to reach it in
// fewer bits.
const quality = { crf: "20", preset: "slow" };

// The ceiling only binds on footage that is hard to compress, like timelapses,
// where each frame differs from the last. It scales with pixels per second
// (roughly YouTube's high-quality upload rates) so 4K and 60 fps get a budget
// that fits them. Published files never fall below the earlier flat 10 Mbps.
export function videoCeiling(
  size: { width: number; height: number },
  fps: number,
  rendition?: Rendition,
) {
  const scale = rendition
    ? rendition.short / Math.min(size.width, size.height)
    : 1;
  const pixels = size.width * size.height * scale * scale;
  const floor = rendition ? 4_000_000 : 10_000_000;
  const rate = pixels * Math.min(Math.max(fps, 1), 60) * 0.14;
  return Math.round(Math.min(50_000_000, Math.max(floor, rate)));
}

// Resolution, frame rate and frame timing pass through. A keyframe every two
// seconds keeps seeking quick. A rendition instead scales the short side down
// and caps playback at 60 fps so phones can decode it.
export function encodeVideo(
  input: string,
  output: string,
  info: VideoInfo,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
  rendition?: Rendition,
) {
  const filters = [videoFilters(info)];
  const capped = Boolean(rendition) && info.fps > 61;
  if (rendition) {
    const { short } = rendition;
    filters.push(
      `scale=w='if(gt(iw,ih),-2,${short})':h='if(gt(iw,ih),${short},-2)'`,
    );
    if (capped) filters.push("fps=60");
  }
  const fps = capped ? 60 : info.fps;
  const ceiling = videoCeiling(info, fps, rendition);
  const child = background(
    spawn(
      /*turbopackIgnore: true*/ process.env.FFMPEG_PATH || "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        ...networkArgs,
        "-i",
        input,
        "-map",
        "0:V:0",
        "-map",
        "0:a:0?",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-vf",
        filters.join(","),
        ...(capped ? [] : ["-fps_mode", "passthrough"]),
        "-c:v",
        "libx264",
        "-preset",
        quality.preset,
        "-crf",
        quality.crf,
        "-maxrate",
        String(ceiling),
        "-bufsize",
        String(ceiling * 2),
        "-g",
        String(Math.max(1, Math.round(fps * 2))),
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-ac",
        "2",
        // A front-loaded index lets browsers start and seek before downloading the file.
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        "-progress",
        "pipe:2",
        "-y",
        output,
      ],
      { stdio: ["ignore", "ignore", "pipe"], signal },
    ),
  );
  let pending = "";
  child.stderr.on("data", (chunk: Buffer) => {
    pending += chunk.toString();
    const lines = pending.split("\n");
    pending = lines.pop()?.slice(-4096) ?? "";
    for (const line of lines)
      if (line.startsWith("out_time_us=")) {
        const seconds = Number(line.slice(12)) / 1_000_000;
        if (Number.isFinite(seconds))
          onProgress(
            Math.max(
              0,
              Math.min(99, Math.floor((seconds / info.duration) * 100)),
            ),
          );
      }
  });
  return processExit(child, "Video encoding");
}

const posterEdge = 1280;

export async function videoPoster(
  input: string,
  info: VideoInfo,
  signal: AbortSignal,
) {
  const child = spawn(
    /*turbopackIgnore: true*/ process.env.FFMPEG_PATH || "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      ...networkArgs,
      // The first frame is often black or mid-fade. Look a moment in instead.
      "-ss",
      String(Math.min(1, info.duration / 2)),
      "-i",
      input,
      "-map",
      "0:V:0",
      "-frames:v",
      "1",
      "-vf",
      `${videoFilters(info)},scale='min(${posterEdge},iw)':'min(${posterEdge},ih)':force_original_aspect_ratio=decrease`,
      "-c:v",
      "png",
      "-f",
      "image2pipe",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "ignore"], signal },
  );
  const done = processExit(child, "Video preview");
  const chunks: Buffer[] = [];
  let size = 0;
  child.stdout.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > 32 * 1024 * 1024) child.kill("SIGKILL");
    else chunks.push(chunk);
  });
  await done;
  if (!size) throw new Error("Could not create a video preview.");
  return sharp(Buffer.concat(chunks)).webp({ quality: 82 }).toBuffer();
}
