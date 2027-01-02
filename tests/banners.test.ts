import { expect, test } from "bun:test";
import {
  type Banner,
  bannerDismissalKey,
  bannerInputSchema,
  bannerStatus,
  bannerTextColor,
} from "@/lib/banner-types";
import { realtimeEnvelopeSchema } from "@/lib/realtime-types";

const input = {
  timeZone: "America/Phoenix",
  message: "Any announcement",
  color: "#abcdef",
  dismissible: true,
  startsAt: "2026-10-23T20:00",
  endsAt: "2026-10-23T21:00",
};
const banner: Banner = {
  ...input,
  id: "a",
  startsAt: "2026-10-24T03:00:00.000Z",
  endsAt: "2026-10-24T04:00:00.000Z",
  updatedAt: "2026-10-20T00:00:00.000Z",
};

test("banner times use the supplied calendar", () => {
  const parsed = bannerInputSchema.parse(input);
  expect(parsed.startsAt.toISOString()).toBe("2026-10-24T03:00:00.000Z");
  expect(
    bannerInputSchema
      .parse({
        ...input,
        startsAt: "2027-07-01T20:00",
        endsAt: "2027-07-01T21:00",
      })
      .startsAt.toISOString(),
  ).toBe("2027-07-02T03:00:00.000Z");
});

test("invalid windows, dates, colors, empty messages, and non-boolean dismissal are rejected", () => {
  for (const patch of [
    { timeZone: undefined },
    { endsAt: input.startsAt },
    { endsAt: "2026-10-23T19:00" },
    { startsAt: "2026-02-30T20:00" },
    { startsAt: "2026-10-23T20:00Z" },
    { color: "url(https://example.com)" },
    { color: "#12345" },
    { message: "   " },
    { message: "x".repeat(501) },
    { dismissible: "false" },
  ])
    expect(bannerInputSchema.safeParse({ ...input, ...patch }).success).toBe(
      false,
    );
});

test("visibility starts inclusively and ends exclusively, independently for overlapping banners", () => {
  const start = Date.parse(banner.startsAt);
  const end = Date.parse(banner.endsAt);
  expect(bannerStatus(banner, start - 1)).toBe("Scheduled");
  expect(bannerStatus(banner, start)).toBe("Active");
  expect(bannerStatus(banner, end - 1)).toBe("Active");
  expect(bannerStatus(banner, end)).toBe("Ended");
  const second = {
    ...banner,
    id: "b",
    endsAt: new Date(end + 1000).toISOString(),
  };
  expect(
    [banner, second].filter(
      (value) => bannerStatus(value, end - 1) === "Active",
    ),
  ).toHaveLength(2);
  expect(
    [banner, second]
      .filter((value) => bannerStatus(value, end) === "Active")
      .map((value) => value.id),
  ).toEqual(["b"]);
});

test("foreground stays readable and a dismissal applies only to its banner revision", () => {
  expect(bannerTextColor("#000000")).toBe("#ffffff");
  expect(bannerTextColor("#ffffff")).toBe("#000000");
  expect(bannerTextColor("#fbbf24")).toBe("#000000");
  expect(bannerTextColor("#0000ff")).toBe("#ffffff");
  expect(bannerDismissalKey(banner)).not.toBe(
    bannerDismissalKey({ ...banner, updatedAt: "2026-10-21T00:00:00.000Z" }),
  );
  expect(bannerDismissalKey(banner)).not.toBe(
    bannerDismissalKey({ ...banner, id: "b" }),
  );
});

test("global realtime envelopes cannot broadcast private resources", () => {
  expect(
    realtimeEnvelopeSchema.safeParse({
      scope: "global",
      id: "banners",
      event: { type: "banners" },
    }).success,
  ).toBe(true);
  for (const type of ["messages", "support", "refresh", "session"])
    expect(
      realtimeEnvelopeSchema.safeParse({
        scope: "global",
        id: "banners",
        event: { type },
      }).success,
    ).toBe(false);
});

test("banner editors supply their own zone and reject skipped wall times", () => {
  const parsed = bannerInputSchema.parse({
    ...input,
    timeZone: "Asia/Kathmandu",
  });
  expect(parsed.startsAt.toISOString()).toBe("2026-10-23T14:15:00.000Z");
  expect(
    bannerInputSchema.safeParse({
      ...input,
      timeZone: "America/New_York",
      startsAt: "2027-03-14T02:30",
      endsAt: "2027-03-14T04:00",
    }).success,
  ).toBe(false);
  expect(
    bannerInputSchema.safeParse({ ...input, timeZone: "Nowhere/Else" }).success,
  ).toBe(false);
});
