import { expect, test } from "bun:test";
import {
  affects,
  mutationResources,
  refreshesRoute,
} from "@/lib/realtime-resources";
import { realtimeEventSchema } from "@/lib/realtime-types";

test("notification/preferences changes leave the feed and open chat alone", () => {
  const event = { type: "refresh", resources: ["notifications"] } as const;
  const parsed = realtimeEventSchema.parse(event);
  expect(affects(parsed, "notifications")).toBe(true);
  expect(affects(parsed, "profile", "circles")).toBe(false);
  expect(refreshesRoute("/", parsed)).toBe(false);
  expect(refreshesRoute("/messages", parsed)).toBe(false);
  expect(mutationResources("/api/notifications/preferences")).toEqual([
    "preferences",
  ]);
});

test("catch-up and previous release events still refresh all readers", () => {
  expect(affects({ type: "refresh" }, "notifications")).toBe(true);
  expect(refreshesRoute("/timeblock", { type: "refresh" })).toBe(true);
  expect(refreshesRoute("/", { type: "ready" })).toBe(true);
  const future = realtimeEventSchema.parse({
    type: "refresh",
    resources: ["future-feature"],
  });
  expect(affects(future, "notifications")).toBe(true);
  expect(realtimeEventSchema.parse({ type: "ready", release: "new" })).toEqual({
    type: "ready",
    release: "new",
  });
});

test("work-session events refresh the schedule but not a messages route", () => {
  const event = realtimeEventSchema.parse({
    type: "refresh",
    resources: ["work-sessions"],
  });
  expect(refreshesRoute("/timeblock", event)).toBe(true);
  expect(refreshesRoute("/messages", event)).toBe(false);
  expect(affects(event, "work-sessions")).toBe(true);
});
