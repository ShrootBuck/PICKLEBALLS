import "server-only";
import { PostHog } from "posthog-node";
import { analyticsContext } from "@/lib/analytics/context";
import {
  analyticsEnabled,
  analyticsProperties,
  redactSecrets,
} from "@/lib/analytics/shared";
import { releaseCommit } from "@/lib/release-id";

const globalAnalytics = globalThis as typeof globalThis & {
  pickleBallsPostHog?: PostHog;
};
export function analyticsConfig() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  if (
    !key ||
    !host ||
    !analyticsEnabled(
      process.env.NODE_ENV,
      process.env.NEXT_PUBLIC_POSTHOG_ENABLED,
      process.env.PB_TEST_DATABASE,
    )
  )
    return null;
  return { key, host };
}
export function getPostHogServer() {
  const config = analyticsConfig();
  if (!config) return null;
  try {
    globalAnalytics.pickleBallsPostHog ??= new PostHog(config.key, {
      host: config.host,
      flushAt: 20,
      flushInterval: 5_000,
      maxQueueSize: 1_000,
      requestTimeout: 5_000,
      featureFlagsRequestTimeoutMs: 1_500,
      enableExceptionAutocapture: false,
      traces: {
        serviceName:
          process.env.BACKGROUND_BACKEND === "postgres" &&
          process.argv.some((v) => v.endsWith("worker.ts"))
            ? "pickleballs-worker"
            : "pickleballs-web",
        serviceVersion: releaseCommit ?? "development",
        environment: process.env.NODE_ENV,
      },
      before_send: (event) => ({
        ...event,
        properties: analyticsProperties(event.properties ?? {}),
      }),
    });
    return globalAnalytics.pickleBallsPostHog;
  } catch {
    return null;
  }
}
export function captureServerEvent(
  event: string,
  properties: Record<string, unknown> = {},
  userId?: string,
) {
  try {
    const context = analyticsContext.getStore();
    const actor = userId ?? context?.userId;
    getPostHogServer()?.capture({
      distinctId: actor ?? "system:pickleballs",
      event,
      groups: context?.circleId ? { circle: context.circleId } : undefined,
      properties: analyticsProperties({
        environment: process.env.NODE_ENV,
        release: releaseCommit,
        source: "server",
        $process_person_profile: Boolean(actor),
        $session_id: context?.sessionId,
        $trace_id: context?.traceId,
        $span_id: context?.spanId,
        request_id: context?.requestId,
        route: context?.route,
        circle_id: context?.circleId,
        ...properties,
      }),
    });
  } catch {
    /* Observability must never affect application work. */
  }
}
export function captureServerException(
  error: unknown,
  properties: Record<string, unknown> = {},
) {
  try {
    const context = analyticsContext.getStore();
    const safe = new Error(
      redactSecrets(error instanceof Error ? error.message : String(error)),
    );
    if (error instanceof Error) {
      safe.name = error.name;
      safe.stack = redactSecrets(error.stack ?? "");
    }
    getPostHogServer()?.captureException(
      safe,
      context?.userId ?? "system:pickleballs",
      analyticsProperties({
        environment: process.env.NODE_ENV,
        release: releaseCommit,
        $process_person_profile: Boolean(context?.userId),
        $session_id: context?.sessionId,
        $trace_id: context?.traceId,
        $span_id: context?.spanId,
        request_id: context?.requestId,
        route: context?.route,
        ...properties,
      }),
    );
  } catch {
    /* Fail open. */
  }
}
export async function flushAnalytics() {
  try {
    await globalAnalytics.pickleBallsPostHog?.flush();
  } catch {
    /* Best effort. */
  }
}
export async function shutdownAnalytics() {
  try {
    await globalAnalytics.pickleBallsPostHog?.shutdown(3_000);
  } catch {
    /* Shutdown stays bounded. */
  }
}
/** Evaluate only at the point of exposure. Missing flags and outages keep existing behavior. */
export async function serverFeatureFlag(
  key: string,
  userId: string,
  fallback: boolean | string,
  circleId?: string,
) {
  try {
    const flags = await getPostHogServer()?.evaluateFlags(userId, {
      flagKeys: [key],
      groups: circleId ? { circle: circleId } : undefined,
    });
    return flags?.getFlag(key) ?? fallback;
  } catch {
    return fallback;
  }
}
