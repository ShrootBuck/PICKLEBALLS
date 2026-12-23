import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  encodeVideo,
  probeVideo,
  smallerVideo,
  videoPoster,
} from "@/lib/video-encoding";

const available =
  spawnSync("ffmpeg", ["-version"]).status === 0 &&
  spawnSync("ffprobe", ["-version"]).status === 0;
if (!available)
  throw new Error("test:media requires ffmpeg and ffprobe on PATH.");
// FFmpeg 5 (production Debian) uses rotation metadata; newer versions expose
// an explicit input override and no longer honor that metadata assignment.
const displayRotation = spawnSync("ffmpeg", ["-hide_banner", "-h", "full"])
  .stdout?.toString()
  .includes("-display_rotation");
let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "pb-video-test-"));
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

for (const fixture of [
  {
    name: "landscape",
    size: "2560x1440",
    rate: 10,
    audio: true,
    rotation: false,
    output: [2560, 1440],
  },
  {
    name: "high-frame-rate",
    size: "1920x1080",
    rate: 240,
    audio: false,
    rotation: false,
    output: [1920, 1080],
  },
  {
    name: "portrait-silent",
    size: "240x320",
    rate: 10,
    audio: false,
    rotation: false,
    output: [240, 320],
  },
  {
    name: "rotated-camera",
    size: "320x240",
    rate: 10,
    audio: false,
    rotation: true,
    output: [240, 320],
  },
])
  test(`encodes ${fixture.name}, preserves resolution, frames and duration, supports seeking, and creates a poster`, async () => {
    const original = join(directory, `${fixture.name}-original.mp4`);
    const input = join(directory, `${fixture.name}.mp4`);
    const args = [
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `testsrc2=size=${fixture.size}:rate=${fixture.rate}`,
    ];
    if (fixture.audio)
      args.push("-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000");
    args.push(
      "-t",
      fixture.rate > 60 ? "2" : "6.4",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
    );
    if (fixture.audio) args.push("-c:a", "aac");
    args.push(fixture.rotation ? original : input);
    expect(spawnSync("ffmpeg", args).status).toBe(0);
    if (fixture.rotation)
      expect(
        spawnSync("ffmpeg", [
          "-v",
          "error",
          ...(displayRotation ? ["-display_rotation", "90"] : []),
          "-i",
          original,
          "-c",
          "copy",
          ...(displayRotation ? [] : ["-metadata:s:v:0", "rotate=90"]),
          input,
        ]).status,
      ).toBe(0);
    const info = await probeVideo(input);
    const controller = new AbortController();
    const output = join(directory, `${fixture.name}-encoded.mp4`);
    await encodeVideo(input, output, info, controller.signal, () => {});
    const bytes = await readFile(output);
    const result = await probeVideo(output);
    expect(Math.abs(result.duration - info.duration)).toBeLessThan(0.3);
    expect([result.width, result.height]).toEqual(fixture.output);
    expect(Math.round(result.fps)).toBe(fixture.rate);
    const frames = spawnSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-count_frames",
      "-show_entries",
      "stream=nb_read_frames",
      "-of",
      "csv=p=0",
      output,
    ]);
    expect(Number(frames.stdout.toString().trim())).toBe(
      Math.round(info.duration * fixture.rate),
    );
    // A keyframe at least every two seconds keeps seeking quick.
    const keyframes = videoTimeline(output)
      .filter((frame) => frame.key)
      .map((frame) => frame.time);
    expect(keyframes[0]).toBeLessThan(0.01);
    for (const [index, time] of [...keyframes, result.duration].entries())
      if (index) expect(time - keyframes[index - 1]).toBeLessThan(2.05);
    // Faststart: the index precedes the media so browsers can seek immediately.
    expect(bytes.indexOf(Buffer.from("moov"))).toBeLessThan(
      bytes.indexOf(Buffer.from("mdat")),
    );
    expect(bytes.includes(Buffer.from("moof"))).toBe(false);
    expect(
      spawnSync("ffmpeg", [
        "-v",
        "error",
        "-ss",
        "1",
        "-i",
        output,
        "-frames:v",
        "1",
        "-f",
        "null",
        "-",
      ]).status,
    ).toBe(0);
    const poster = await videoPoster(input, info, controller.signal);
    expect(poster.subarray(8, 12).toString()).toBe("WEBP");
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(
      encodeVideo(
        input,
        join(directory, `${fixture.name}-cancelled.mp4`),
        info,
        cancelled.signal,
        () => {},
      ),
    ).rejects.toThrow();
  }, 120_000);

for (const fixture of [
  { name: "landscape", size: "2560x1440", rate: 120, output: [1280, 720] },
  { name: "portrait", size: "1080x1920", rate: 30, output: [720, 1280] },
])
  test(`makes a 720p ${fixture.name} rendition a phone can decode`, async () => {
    const input = join(directory, `rendition-${fixture.name}.mp4`);
    expect(
      spawnSync("ffmpeg", [
        "-y",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        `testsrc2=size=${fixture.size}:rate=${fixture.rate}`,
        "-t",
        "2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        input,
      ]).status,
    ).toBe(0);
    const info = await probeVideo(input);
    const output = join(directory, `rendition-${fixture.name}-720.mp4`);
    await encodeVideo(
      input,
      output,
      info,
      new AbortController().signal,
      () => {},
      { short: 720 },
    );
    const result = await probeVideo(output);
    expect([result.width, result.height]).toEqual(fixture.output);
    expect(Math.abs(result.duration - info.duration)).toBeLessThan(0.3);
    // High frame rates are capped; ordinary ones pass through.
    expect(Math.round(result.fps)).toBe(Math.min(60, fixture.rate));
    const bytes = await readFile(output);
    expect(bytes.indexOf(Buffer.from("moov"))).toBeLessThan(
      bytes.indexOf(Buffer.from("mdat")),
    );
  }, 120_000);

function videoTimeline(file: string) {
  const probe = spawnSync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "packet=pts_time,flags",
    "-of",
    "json",
    file,
  ]);
  expect(probe.status).toBe(0);
  const { packets } = JSON.parse(probe.stdout.toString()) as {
    packets: { pts_time: string; flags: string }[];
  };
  return packets
    .map((p) => ({ time: Number(p.pts_time), key: p.flags.includes("K") }))
    .sort((a, b) => a.time - b.time);
}

test("preserves mixed camera timing and caps fast sections even below 60 fps on average", async () => {
  // A long 30 fps intro makes FFmpeg guess a 30 Hz clock. Follow with
  // 120 and 60 fps sections and a small amount of camera clock drift.
  const input = join(directory, "mixed.mov");
  expect(
    spawnSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=180x320:rate=120:duration=14",
      "-vf",
      "select='if(lt(t,8),not(mod(n,4)),if(lt(t,10),1,not(mod(n,2))))',settb=1/48000,setpts='PTS+20*floor(max(T-8,0))'",
      "-enc_time_base:v",
      "1:48000",
      "-fps_mode",
      "passthrough",
      "-c:v",
      "libx264",
      input,
    ]).status,
  ).toBe(0);
  const info = await probeVideo(input);
  expect(info.fps).toBeLessThan(60);
  const source = videoTimeline(input);
  expect(source.length).toBe(720);
  const signal = new AbortController().signal;
  for (const rendition of [undefined, { short: 90 }]) {
    const output = join(directory, `mixed-${rendition?.short ?? "full"}.mp4`);
    await encodeVideo(input, output, info, signal, () => {}, rendition);
    const frames = videoTimeline(output);
    const expected = source.filter(
      (_, i) => !rendition || i < 240 || i >= 480 || i % 2 === 0,
    );
    expect(frames.length).toBe(expected.length);
    let lastKey = 0;
    for (const [i, frame] of frames.entries()) {
      expect(Math.abs(frame.time - expected[i].time)).toBeLessThan(0.00001);
      expect(frame.time - lastKey).toBeLessThan(2.05);
      if (frame.key) lastKey = frame.time;
    }
    // The broken encode could decode without errors yet display solid gray
    // for entire sections. Every testsrc2 frame contains contrasting bars.
    const decoded = spawnSync("ffmpeg", [
      "-v",
      "error",
      "-xerror",
      "-i",
      output,
      "-vf",
      "scale=8:8,format=gray",
      "-fps_mode",
      "passthrough",
      "-enc_time_base:v",
      "1:48000",
      "-f",
      "rawvideo",
      "pipe:1",
    ]);
    expect(decoded.status).toBe(0);
    expect(decoded.stdout.length).toBe(expected.length * 64);
    for (let i = 0; i < decoded.stdout.length; i += 64) {
      const pixels = decoded.stdout.subarray(i, i + 64);
      expect(Math.max(...pixels) - Math.min(...pixels)).toBeGreaterThan(32);
    }
  }
}, 120_000);

async function lowBitrateSource(name: string, extra: string[] = []) {
  const input = join(directory, `${name}.mov`);
  expect(
    spawnSync("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=30",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=48000",
      "-t",
      "6",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "45",
      "-pix_fmt",
      "yuv420p",
      "-g",
      "30",
      ...extra,
      "-c:a",
      "aac",
      "-b:a",
      "32k",
      "-metadata",
      "location=+40.7128-074.0060/",
      "-metadata",
      "comment=secret-location",
      input,
    ]).status,
  ).toBe(0);
  return input;
}

test("publishes an already playable upload when re-encoding would make it larger", async () => {
  const input = await lowBitrateSource("kept");
  const info = await probeVideo(input);
  const encoded = join(directory, "kept-encoded.mp4");
  const signal = new AbortController().signal;
  await encodeVideo(input, encoded, info, signal, () => {});
  const chosen = await smallerVideo(input, encoded, signal);
  expect(chosen).not.toBe(encoded);
  const [kept, original, reencoded] = await Promise.all(
    [chosen, input, encoded].map((path) => readFile(path)),
  );
  expect(kept.length).toBeLessThan(reencoded.length);
  // A rewrap, not an encode: about the size of the upload.
  expect(kept.length).toBeLessThan(original.length * 1.05);
  expect(kept.includes(Buffer.from("secret-location"))).toBe(false);
  expect(kept.includes(Buffer.from("+40.7128"))).toBe(false);
  expect(kept.indexOf(Buffer.from("moov"))).toBeLessThan(
    kept.indexOf(Buffer.from("mdat")),
  );
  const result = await probeVideo(chosen);
  expect(Math.abs(result.duration - info.duration)).toBeLessThan(0.3);
  expect([result.width, result.height]).toEqual([640, 360]);
}, 120_000);

test("keeps the encode when the upload would not play or seek well everywhere", async () => {
  const signal = new AbortController().signal;
  for (const [name, extra] of [
    // A keyframe only at the start makes seeking slow.
    ["sparse-keyframes", ["-g", "600"]],
    ["ten-bit", ["-pix_fmt", "yuv420p10le", "-profile:v", "high10"]],
  ] as const) {
    const input = await lowBitrateSource(name, [...extra]);
    const info = await probeVideo(input);
    const encoded = join(directory, `${name}-encoded.mp4`);
    await encodeVideo(input, encoded, info, signal, () => {});
    expect((await readFile(encoded)).length).toBeGreaterThan(
      (await readFile(input)).length,
    );
    expect(await smallerVideo(input, encoded, signal)).toBe(encoded);
  }
}, 120_000);

test("rejects invalid video data without exposing input URLs", async () => {
  const invalid = join(directory, "invalid.mp4");
  await writeFile(invalid, "not a video");
  await expect(probeVideo(invalid)).rejects.toThrow("Video inspection failed");
});
