import { expect, test } from "bun:test";
import { playbackTicket } from "@/lib/media-playback";
import { uploadTicketSchema } from "@/lib/media-policy";
import {
  formatTimelapseDuration,
  timelapseBadge,
  timelapseFromClient,
} from "@/lib/timelapse-policy";

const now = Date.UTC(2026, 10, 18, 18, 30);
const session = {
  startedAt: now - 23 * 60_000,
  endedAt: now,
  activeSeconds: 22 * 60 + 40,
};

test("accepts a plausible session and rejects impossible ones", () => {
  expect(timelapseFromClient(session, now)).toEqual(session);
  // Ends before it starts.
  expect(
    timelapseFromClient({ ...session, endedAt: session.startedAt - 1 }, now),
  ).toBeNull();
  // More active time than the session lasted.
  expect(
    timelapseFromClient({ ...session, activeSeconds: 60 * 60 }, now),
  ).toBeNull();
  // Ends well in the future.
  expect(
    timelapseFromClient(
      { ...session, endedAt: now + 60 * 60_000, startedAt: now },
      now,
    ),
  ).toBeNull();
  // A slightly fast phone clock is fine.
  expect(
    timelapseFromClient(
      {
        ...session,
        startedAt: session.startedAt + 60_000,
        endedAt: now + 60_000,
      },
      now,
    ),
  ).not.toBeNull();
  expect(timelapseFromClient({ startedAt: "yesterday" }, now)).toBeNull();
});

test("upload tickets only accept timelapse sessions on videos", () => {
  expect(
    uploadTicketSchema.safeParse({
      mimeType: "video/mp4",
      sizeBytes: 40_000_000,
      timelapse: session,
    }).success,
  ).toBe(true);
  expect(
    uploadTicketSchema.safeParse({
      mimeType: "image/jpeg",
      sizeBytes: 4_000_000,
      timelapse: session,
    }).success,
  ).toBe(false);
  // Older apps never send the field.
  expect(
    uploadTicketSchema.safeParse({ mimeType: "video/mp4", sizeBytes: 1 })
      .success,
  ).toBe(true);
});

test("the badge drops when the stored video is longer than its session", () => {
  expect(timelapseBadge({ timelapse: session, duration: 15 })).toEqual(session);
  expect(timelapseBadge({ timelapse: session, duration: null })).toEqual(
    session,
  );
  expect(timelapseBadge({ timelapse: session, duration: 3600 })).toBeNull();
  expect(timelapseBadge({ timelapse: null, duration: 15 })).toBeNull();
  expect(
    timelapseBadge({ timelapse: { activeSeconds: 10 }, duration: 5 }),
  ).toBeNull();
});

test("playback tickets carry the badge", async () => {
  const media = {
    id: "v_00000000-0000-4000-8000-000000000000",
    objectKey: "videos/a.mp4",
    mimeType: "video/mp4",
    duration: 15,
    posterKey: null,
    width: 2268,
    height: 4032,
    variants: [],
  };
  expect((await playbackTicket(media)).timelapse).toBeNull();
  expect(
    (await playbackTicket({ ...media, timelapse: session })).timelapse,
  ).toEqual(session);
});

test("formats session lengths like the overlay does", () => {
  expect(formatTimelapseDuration(45.9)).toBe("45s");
  expect(formatTimelapseDuration(22 * 60 + 40)).toBe("22m 40s");
  expect(formatTimelapseDuration(3600 + 5 * 60 + 59)).toBe("1h 05m");
});
