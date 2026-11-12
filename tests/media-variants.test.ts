import { expect, test } from "bun:test";
import { createEncodeLane } from "@/lib/encode-lane";
import {
  mediaVariants,
  photoVariantFor,
  photoWidthsFor,
  pickVideoSource,
  videoRenditionsFor,
} from "@/lib/media-variants";

const sources = [
  { url: "full", width: 3840, height: 2160 },
  { url: "1080", width: 1920, height: 1080 },
  { url: "720", width: 1280, height: 720 },
];

test("copies are only made when they are smaller than the source", () => {
  expect(photoWidthsFor(4096)).toEqual([480, 1280]);
  expect(photoWidthsFor(1000)).toEqual([480]);
  expect(photoWidthsFor(480)).toEqual([]);
  const shorts = (width: number, height: number) =>
    videoRenditionsFor({ width, height }).map((item) => item.short);
  expect(shorts(3840, 2160)).toEqual([1080, 720]);
  expect(shorts(2160, 3840)).toEqual([1080, 720]);
  expect(shorts(1920, 1080)).toEqual([720]);
  expect(shorts(1280, 720)).toEqual([]);
});

test("stored variants are read defensively", () => {
  expect(mediaVariants(null)).toEqual([]);
  expect(mediaVariants("[]")).toEqual([]);
  expect(
    mediaVariants([
      null,
      { key: "a", width: 480, height: 320, sizeBytes: 1 },
      { key: "b", width: 0, height: 320, sizeBytes: 1 },
    ]),
  ).toEqual([{ key: "a", width: 480, height: 320, sizeBytes: 1 }]);
});

test("a photo request gets the smallest copy that is wide enough", () => {
  const variants = [
    { key: "w1280", width: 1280, height: 853, sizeBytes: 1 },
    { key: "w480", width: 480, height: 320, sizeBytes: 1 },
  ];
  expect(photoVariantFor(variants, 480)?.key).toBe("w480");
  expect(photoVariantFor(variants, 481)?.key).toBe("w1280");
  // Nothing is wide enough: the caller serves the full photo.
  expect(photoVariantFor(variants, 2000)).toBeUndefined();
});

test("the player loads the smallest video that fills its box", () => {
  // A phone feed slide: 390 CSS px wide at 3x needs about 1170 px.
  expect(pickVideoSource(sources, { width: 390, height: 488 }, 3)?.url).toBe(
    "720",
  );
  // A 1x desktop feed slide.
  expect(pickVideoSource(sources, { width: 448, height: 560 }, 1)?.url).toBe(
    "720",
  );
  // Fullscreen on a 4K display needs the full-quality file.
  expect(pickVideoSource(sources, { width: 3840, height: 2160 }, 1)?.url).toBe(
    "full",
  );
  expect(pickVideoSource(sources, { width: 1920, height: 1080 }, 1)?.url).toBe(
    "1080",
  );
  // Data Saver takes the smallest; an unmeasured player does too.
  expect(
    pickVideoSource(sources, { width: 3840, height: 2160 }, 1, true)?.url,
  ).toBe("720");
  expect(pickVideoSource(sources, { width: 0, height: 0 }, 2)?.url).toBe("720");
  expect(pickVideoSource([], { width: 100, height: 100 }, 1)).toBeUndefined();
});

test("the encode lane runs one job at a time and uploads interrupt background work", async () => {
  const lane = createEncodeLane();
  const events: string[] = [];
  let running = 0;
  const job = (name: string, kind: "upload" | "background") =>
    lane(kind, async (yieldSignal) => {
      expect(++running).toBe(1);
      events.push(`start ${name}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 30);
        yieldSignal.addEventListener("abort", () => {
          clearTimeout(timer);
          events.push(`yield ${name}`);
          resolve();
        });
      });
      running--;
      events.push(`end ${name}`);
    });
  const background = job("copies", "background");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await Promise.all([background, job("a", "upload"), job("b", "upload")]);
  expect(events).toEqual([
    "start copies",
    "yield copies",
    "end copies",
    "start a",
    "end a",
    "start b",
    "end b",
  ]);
  // A failed job must not block the lane.
  await expect(
    lane("upload", async () => {
      throw new Error("encode failed");
    }),
  ).rejects.toThrow("encode failed");
  await lane("background", async () => events.push("after failure"));
  expect(events.at(-1)).toBe("after failure");
});
