import { expect, test } from "bun:test";
import { queueRealtimeEvent } from "@/lib/realtime-batch";
import type { RealtimeEnvelope } from "@/lib/realtime-types";

test("overlapping resources coalesce per audience, media stays distinct", () => {
  const pending = new Map<string, RealtimeEnvelope>();
  const id = "same-id";
  queueRealtimeEvent(pending, {
    scope: "circle",
    id,
    event: { type: "refresh", resources: ["tasks", "feed"] },
  });
  queueRealtimeEvent(pending, {
    scope: "circle",
    id,
    event: { type: "refresh", resources: ["comments", "feed"] },
  });
  queueRealtimeEvent(pending, {
    scope: "user",
    id,
    event: { type: "refresh", resources: ["notifications"] },
  });
  for (let i = 0; i < 3; i++)
    queueRealtimeEvent(pending, {
      scope: "user",
      id,
      event: { type: "media" },
    });
  expect([...pending.values()]).toEqual([
    {
      scope: "circle",
      id,
      event: { type: "refresh", resources: ["comments", "feed", "tasks"] },
    },
    {
      scope: "user",
      id,
      event: { type: "refresh", resources: ["notifications"] },
    },
    { scope: "user", id, event: { type: "media" } },
  ]);
});

test("a full catch-up wins over named invalidations in either order", () => {
  const pending = new Map<string, RealtimeEnvelope>();
  const audience = { scope: "user", id: "alice" } as const;
  for (const resources of [["tasks"], undefined, ["feed"]] as const) {
    queueRealtimeEvent(pending, {
      ...audience,
      event: { type: "refresh", resources: resources && [...resources] },
    });
  }
  expect([...pending.values()]).toEqual([
    { ...audience, event: { type: "refresh", resources: undefined } },
  ]);
});

test("likes reach open discussions and repeat edits reach Today", () => {
  const pending = new Map<string, RealtimeEnvelope>();
  for (const scope of ["circle", "user"] as const)
    queueRealtimeEvent(pending, {
      scope,
      id: "a",
      event: { type: "refresh", resources: ["feed"] },
    });
  expect([...pending.values()].map(({ event }) => event)).toEqual([
    { type: "refresh", resources: ["feed", "comments"] },
    { type: "refresh", resources: ["feed", "tasks"] },
  ]);
});
