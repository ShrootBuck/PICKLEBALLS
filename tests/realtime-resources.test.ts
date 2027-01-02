import { expect, test } from "bun:test";
import {
  affects,
  mutationResources,
  refreshesRoute,
} from "@/lib/realtime-resources";
import { realtimeEventSchema } from "@/lib/realtime-types";

test("screen time submissions update the shared reminder on every route", () => {
  const event = realtimeEventSchema.parse({
    type: "refresh",
    resources: ["screen-time"],
  });
  for (const path of [
    "/",
    "/feed",
    "/squad",
    "/settings",
    "/streaks",
    "/screen-time",
  ])
    expect(refreshesRoute(path, event)).toBe(true);
});

test("notification/preferences changes leave Today and the feed alone", () => {
  const event = { type: "refresh", resources: ["notifications"] } as const;
  const parsed = realtimeEventSchema.parse(event);
  expect(affects(parsed, "notifications")).toBe(true);
  expect(affects(parsed, "profile", "circles")).toBe(false);
  expect(refreshesRoute("/", parsed)).toBe(false);
  expect(refreshesRoute("/feed", parsed)).toBe(false);
  expect(mutationResources("/api/notifications/preferences")).toEqual([
    "preferences",
  ]);
});

test("catch-up and previous release events still refresh all readers", () => {
  expect(affects({ type: "refresh" }, "notifications")).toBe(true);
  expect(refreshesRoute("/streaks", { type: "refresh" })).toBe(true);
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

test("private moderation updates refresh the queue without reloading ordinary feeds", () => {
  const event = realtimeEventSchema.parse({
    type: "refresh",
    resources: ["moderation"],
  });
  expect(refreshesRoute("/safety", event)).toBe(true);
  expect(refreshesRoute("/feed", event)).toBe(false);
  expect(affects(event, "notifications")).toBe(false);
});
