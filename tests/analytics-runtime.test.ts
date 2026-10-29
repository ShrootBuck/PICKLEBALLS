import { afterAll, expect, mock, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { type Context, trace } from "@opentelemetry/api";
import type { AnalyticsContext } from "@/lib/analytics/context";

mock.module("server-only", () => ({}));

// Emulate the state installed by Next's separate instrumentation bundle.
const emitted: Record<string, unknown>[] = [];
const context = new AsyncLocalStorage<AnalyticsContext>();
const runtime = globalThis as typeof globalThis & {
  pickleBallsAnalyticsContext?: AsyncLocalStorage<AnalyticsContext>;
  pickleBallsLogProvider?: unknown;
  pickleBallsLogsInitialized?: boolean;
};
runtime.pickleBallsAnalyticsContext = context;
runtime.pickleBallsLogProvider = {
  getLogger: () => ({
    emit: (record: Record<string, unknown>) => emitted.push(record),
  }),
};
runtime.pickleBallsLogsInitialized = true;

const { analyticsContext, setAnalyticsActor } = await import(
  "@/lib/analytics/context"
);
const { initializeLogs, writeLog } = await import("@/lib/analytics/logs");

afterAll(() => {
  delete runtime.pickleBallsAnalyticsContext;
  delete runtime.pickleBallsLogProvider;
  delete runtime.pickleBallsLogsInitialized;
});

test("route bundles use the startup logger and shared request context", () => {
  expect(analyticsContext).toBe(context);
  const originalConsole = console.info;
  initializeLogs();
  expect(console.info).toBe(originalConsole);
  context.run(
    {
      requestId: "request-123",
      sessionId: "session-123",
      route: "/api/mood",
      traceId: "a".repeat(32),
      spanId: "b".repeat(16),
    },
    () => {
      setAnalyticsActor({ id: "member-123" }, "circle-123");
      writeLog("info", "POST /api/mood 200", {
        password: "never-send",
        status: 200,
      });
    },
  );
  expect(emitted).toHaveLength(1);
  expect(trace.getSpanContext(emitted[0].context as Context)).toMatchObject({
    traceId: "a".repeat(32),
    spanId: "b".repeat(16),
    traceFlags: 1,
  });
  expect(emitted[0]).toMatchObject({
    body: "POST /api/mood 200",
    attributes: {
      status: 200,
      password: "[redacted]",
      posthogDistinctId: "member-123",
      sessionId: "session-123",
      request_id: "request-123",
      route: "/api/mood",
      circle_id: "circle-123",
    },
  });
});
