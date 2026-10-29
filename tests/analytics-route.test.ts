import { expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const events: {
  event: string;
  props: Record<string, unknown>;
  user?: string;
}[] = [];
let broken = false;
mock.module("@/lib/analytics/server", () => ({
  analyticsConfig: () => ({ key: "test", host: "https://example.invalid" }),
  getPostHogServer: () => ({
    startSpan: () => {
      if (broken) throw new Error("SDK failed");
      return { end() {}, setAttribute() {}, setStatus() {} };
    },
  }),
  captureServerEvent: (
    event: string,
    props: Record<string, unknown>,
    user?: string,
  ) => {
    if (broken) throw new Error("SDK failed");
    events.push({ event, props, user });
  },
  captureServerException: () => {},
}));
mock.module("@/lib/analytics/logs", () => ({
  writeLog: () => {
    if (broken) throw new Error("Exporter failed");
  },
}));
const { setAnalyticsActor, setAnalyticsInput } = await import(
  "@/lib/analytics/context"
);
const { instrumentRoute } = await import("@/lib/analytics/route");

test("only confirmed successful mutations emit product events", async () => {
  events.length = 0;
  const response = Response.json(
    { ok: true },
    {
      status: 201,
      headers: { "set-cookie": "original=1", "x-custom": "kept" },
    },
  );
  const route = instrumentRoute("/api/commitments", async () => {
    setAnalyticsActor({ id: "alice" }, "circle");
    setAnalyticsInput({ title: "Study", token: "secret" });
    return response;
  });
  const actual = await route(
    new Request("https://example.test/api/commitments", { method: "POST" }),
  );
  expect(actual).toBe(response);
  expect(actual.headers.get("set-cookie")).toBe("original=1");
  expect(events[0].event).toBe("task_created");
  expect(events[0].props.input).toEqual({
    title: "Study",
    token: "[redacted]",
  });
  events.length = 0;
  await instrumentRoute("/api/commitments", async () =>
    Response.json({ error: "Invalid" }, { status: 400 }),
  )(new Request("https://example.test/api/commitments", { method: "POST" }));
  expect(events.map((v) => v.event)).toEqual(["api_request_failed"]);
});
test("analytics outages cannot turn a successful write into an error", async () => {
  broken = true;
  try {
    const route = instrumentRoute("/api/commitments", async () => {
      setAnalyticsActor({ id: "alice" });
      return Response.json({ saved: true });
    });
    expect(
      await (
        await route(
          new Request("https://example.test/api/commitments", {
            method: "POST",
          }),
        )
      ).json(),
    ).toEqual({ saved: true });
  } finally {
    broken = false;
  }
});
test("message retries share a deduplication ID", async () => {
  events.length = 0;
  const route = instrumentRoute("/api/messages/[id]", async () => {
    setAnalyticsActor({ id: "alice" });
    setAnalyticsInput({ clientId: "stable", body: "hello" });
    return Response.json({ sent: true });
  });
  await route(
    new Request("https://example.test/api/messages/thread", { method: "POST" }),
  );
  await route(
    new Request("https://example.test/api/messages/thread", { method: "POST" }),
  );
  expect(events[0].props.$insert_id).toBe(events[1].props.$insert_id);
});
test("a telemetry outage preserves the original application error", async () => {
  const original = new Error("application failure");
  broken = true;
  try {
    await expect(
      instrumentRoute("/api/commitments", async () => {
        throw original;
      })(
        new Request("https://example.test/api/commitments", { method: "POST" }),
      ),
    ).rejects.toBe(original);
  } finally {
    broken = false;
  }
});
