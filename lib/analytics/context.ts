import { AsyncLocalStorage } from "node:async_hooks";

export type AnalyticsContext = {
  userId?: string;
  circleId?: string;
  sessionId?: string;
  requestId?: string;
  route?: string;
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
