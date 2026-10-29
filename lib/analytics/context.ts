import { AsyncLocalStorage } from "node:async_hooks";

export type AnalyticsContext = {
  userId?: string;
  circleId?: string;
  sessionId?: string;
  requestId?: string;
  route?: string;
  input?: unknown;
};
export const analyticsContext = new AsyncLocalStorage<AnalyticsContext>();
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
