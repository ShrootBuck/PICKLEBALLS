import { spawn } from "node:child_process";
import { rm, stat } from "node:fs/promises";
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

type ProbedStream = {
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  field_order?: string;
  color_transfer?: string;
  color_primaries?: string;
  channels?: number;
  avg_frame_rate?: string;
  duration?: string;
  disposition?: { attached_pic?: number };
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
};

async function probeStreams(input: string, signal?: AbortSignal) {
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
  const data = JSON.parse(output) as {
    streams?: ProbedStream[];
    format?: { duration?: string };
  };
  // Capital V in -map 0:V:0 skips cover art the same way.
  const video = data.streams?.find(
    (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
  );
  const audio = data.streams?.find((s) => s.codec_type === "audio");
  return { format: data.format, video, audio };
}

export async function probeVideo(
  input: string,
  signal?: AbortSignal,
): Promise<VideoInfo> {
  const { format, video: stream } = await probeStreams(input, signal);
  const duration = Number(format?.duration ?? stream?.duration);
  if (
    !stream?.width ||
    !stream.height ||
    stream.width <= 0 ||
    stream.height <= 0 ||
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
    hdr: ["smpte2084", "arib-std-b67"].includes(stream.color_transfer ?? ""),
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

// Keep the CRF 20 quality target and use medium to reduce time in the video queue.
const quality = { crf: "20", preset: "medium" };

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

// A 30 fps intro can make FFmpeg choose a 1/30 encoder time base even if
// later sections run at 120 fps. Passthrough alone then rounds distinct
// frames to the same PTS. This clock fits 48 kHz edits and common NTSC rates.
const videoClock = 240_000;
const renditionFps = 60;

export function encodeVideo(
  input: string,
  output: string,
  info: VideoInfo,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
  rendition?: Rendition,
) {
  const filters: string[] = [];
  if (rendition) {
    // Keep the first frame in each 1/60 s interval, before expensive HDR
    // processing. A file's average fps can hide bursts of much faster video.
    // Use integer ticks so rounding at a slot boundary never drops a CFR frame.
    const ticks = videoClock / renditionFps;
    filters.push(
      `settb=1/${videoClock}`,
      `select='isnan(prev_selected_pts)+gt(floor(pts/${ticks}),floor(prev_selected_pts/${ticks}))'`,
    );
  }
  filters.push(videoFilters(info));
  if (rendition) {
    const { short } = rendition;
    filters.push(
      `scale=w='if(gt(iw,ih),-2,${short})':h='if(gt(iw,ih),${short},-2)'`,
    );
  }
  const fps = rendition ? Math.min(info.fps, renditionFps) : info.fps;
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
        "-fps_mode",
        "passthrough",
        "-enc_time_base:v",
        `1:${videoClock}`,
        "-c:v",
        "libx264",
        // Size the rendition's H.264 level for 60 fps even when FFmpeg
        // guesses 30 or 120 from the original. PTS still drive playback.
        ...(rendition ? ["-x264-params", `fps=${renditionFps}`] : []),
        "-preset",
        quality.preset,
        "-crf",
        quality.crf,
        "-maxrate",
        String(ceiling),
        "-bufsize",
        String(ceiling * 2),
        "-force_key_frames",
        "expr:gte(t,n_forced*2)",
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

const playableProfiles = new Set([
  "Baseline",
  "Constrained Baseline",
  "Main",
  "High",
]);
// The encode's two-second keyframes keep seeking quick. A kept upload may
// space them further apart, as phones do, but not much more.
const maxKeyframeGap = 5;

// Whether an upload already meets every rule the encode enforces: 8-bit 4:2:0
// H.264 in a profile every browser decodes, square pixels, even dimensions, no
// rotation, no HDR, progressive frames, and silent or stereo AAC audio.
export async function browserSafeVideo(input: string, signal: AbortSignal) {
  const { video, audio } = await probeStreams(input, signal);
  if (!video?.width || !video.height) return false;
  const rotation =
    Number(video.tags?.rotate ?? 0) ||
    Number(video.side_data_list?.find((d) => d.rotation)?.rotation ?? 0);
  const safe =
    video.codec_name === "h264" &&
    playableProfiles.has(video.profile ?? "") &&
    video.pix_fmt === "yuv420p" &&
    video.width % 2 === 0 &&
    video.height % 2 === 0 &&
    ["1:1", "0:1", "N/A", undefined].includes(video.sample_aspect_ratio) &&
    !rotation &&
    !["smpte2084", "arib-std-b67"].includes(video.color_transfer ?? "") &&
    video.color_primaries !== "bt2020" &&
    ["progressive", "unknown", undefined].includes(video.field_order) &&
    (!audio ||
      (audio.codec_name === "aac" &&
        audio.profile === "LC" &&
        (audio.channels ?? 0) >= 1 &&
        (audio.channels ?? 0) <= 2));
  return safe && (await keyframesWithin(input, maxKeyframeGap, signal));
}

// Reads packet headers only; nothing is decoded.
async function keyframesWithin(
  input: string,
  seconds: number,
  signal: AbortSignal,
) {
  const child = spawn(
    /*turbopackIgnore: true*/ process.env.FFPROBE_PATH || "ffprobe",
    [
      "-v",
      "error",
      ...networkArgs,
      "-select_streams",
      "V:0",
      "-show_entries",
      "packet=pts_time,flags",
      "-of",
      "csv=p=0",
      input,
    ],
    { stdio: ["ignore", "pipe", "ignore"], signal },
  );
  const done = processExit(child, "Video inspection");
  let pending = "";
  let first: number | undefined;
  let last: number | undefined;
  let end = 0;
  let widest = 0;
  const read = (line: string) => {
    const [time, flags] = line.split(",");
    const at = Number(time);
    if (!Number.isFinite(at)) return;
    end = Math.max(end, at);
    if (!flags?.includes("K")) return;
    first = Math.min(first ?? at, at);
    if (last !== undefined) widest = Math.max(widest, at - last);
    last = at;
  };
  child.stdout.on("data", (chunk: Buffer) => {
    const lines = (pending + chunk.toString()).split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) read(line);
  });
  await done;
  read(pending);
  if (first === undefined || last === undefined) return false;
  return first < 0.5 && Math.max(widest, end - last) <= seconds;
}

// Rewraps the upload's first video and audio streams without re-encoding,
// dropping metadata such as location, with the index at the front.
export function remuxVideo(input: string, output: string, signal: AbortSignal) {
  const child = spawn(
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
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      "-f",
      "mp4",
      "-y",
      output,
    ],
    { stdio: ["ignore", "ignore", "ignore"], signal },
  );
  return processExit(child, "Video rewrap");
}

// Re-encoding cannot improve on its source. When the encode came out larger
// than an upload that already plays everywhere, publish the upload instead,
// rewrapped without metadata. Returns the path of the file to publish.
export async function smallerVideo(
  source: string,
  encoded: string,
  signal: AbortSignal,
) {
  const encodedBytes = (await stat(encoded)).size;
  if ((await stat(source)).size >= encodedBytes) return encoded;
  const copy = `${encoded}.kept.mp4`;
  try {
    if (!(await browserSafeVideo(source, signal))) return encoded;
    await remuxVideo(source, copy, signal);
    if ((await stat(copy)).size >= encodedBytes) {
      await rm(copy, { force: true });
      return encoded;
    }
    return copy;
  } catch {
    // An upload that cannot be inspected or rewrapped keeps its encode.
    signal.throwIfAborted();
    await rm(copy, { force: true });
    return encoded;
  }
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
