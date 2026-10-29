import { AsyncLocalStorage } from "node:async_hooks";

export type AnalyticsContext = {
  userId?: string;
  circleId?: string;
  sessionId?: string;
  requestId?: string;
  route?: string;
  traceId?: string;
  spanId?: string;
  input?: unknown;
};
// Instrumentation and route handlers can live in different Next server bundles.
const globalAnalytics = globalThis as typeof globalThis & {
  pickleBallsAnalyticsContext?: AsyncLocalStorage<AnalyticsContext>;
};
globalAnalytics.pickleBallsAnalyticsContext ??=
  new AsyncLocalStorage<AnalyticsContext>();
export const analyticsContext = globalAnalytics.pickleBallsAnalyticsContext;
export function setAnalyticsActor(
  user: { id: string } | null | undefined,
  circleId?: string,
) {
  const context = analyticsContext.getStore();
  if (!context || !user) return;
  context.userId = user.id;
  if (circleId) context.circleId = circleId;
}
export function setAnalyticsInput(input: unknown) {
  const context = analyticsContext.getStore();
  if (context) context.input = input;
}
/** A native PostHog span exposes its IDs through the standard traceparent header. */
export function setAnalyticsTrace(traceparent: string | null | undefined) {
  const context = analyticsContext.getStore();
  const match = traceparent?.match(
    /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i,
  );
  if (!context || !match || /^0+$/.test(match[1]) || /^0+$/.test(match[2]))
    return;
  context.traceId = match[1].toLowerCase();
  context.spanId = match[2].toLowerCase();
}
