import "server-only";
import { ROOT_CONTEXT, TraceFlags, trace } from "@opentelemetry/api";
import { SeverityNumber } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchLogRecordProcessor,
  LoggerProvider,
} from "@opentelemetry/sdk-logs";
import { analyticsContext } from "@/lib/analytics/context";
import { analyticsConfig } from "@/lib/analytics/server";
import { analyticsProperties, redactSecrets } from "@/lib/analytics/shared";
import { releaseCommit } from "@/lib/release-id";

const globalAnalytics = globalThis as typeof globalThis & {
  pickleBallsLogProvider?: LoggerProvider;
  pickleBallsLogsInitialized?: boolean;
};
export function initializeLogs(service = "pickleballs-web") {
  if (globalAnalytics.pickleBallsLogsInitialized) return;
  const config = analyticsConfig();
  if (!config) return;
  try {
    globalAnalytics.pickleBallsLogProvider = new LoggerProvider({
      resource: resourceFromAttributes({
        "service.name": service,
        "service.version": releaseCommit ?? "development",
        "deployment.environment": process.env.NODE_ENV ?? "development",
      }),
      processors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: `${config.host}/i/v1/logs`,
            headers: { Authorization: `Bearer ${config.key}` },
            timeoutMillis: 3_000,
          }),
          scheduledDelayMillis: 5_000,
          maxQueueSize: 512,
          maxExportBatchSize: 64,
        }),
      ],
    });
    globalAnalytics.pickleBallsLogsInitialized = true;
    // Preserve stdout (Coolify) and mirror application diagnostics to PostHog.
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        original(...args);
        try {
          writeLog(
            level === "log" ? "info" : level,
            args
              .map((arg) =>
                typeof arg === "string"
                  ? redactSecrets(arg)
                  : JSON.stringify(analyticsProperties({ value: arg }).value),
              )
              .join(" "),
          );
        } catch {
          /* Preserve console even for cyclic values. */
        }
      };
    }
    writeLog("info", "Observability initialized", { service });
  } catch {
    /* A logger cannot prevent startup. */
  }
}
export function writeLog(
  level: "info" | "warn" | "error" | "debug",
  body: string,
  properties: Record<string, unknown> = {},
) {
  try {
    const context = analyticsContext.getStore();
    const attributes = analyticsProperties({
      ...properties,
      posthogDistinctId: context?.userId,
      sessionId: context?.sessionId,
      request_id: context?.requestId,
      route: context?.route,
      circle_id: context?.circleId,
    });
    globalAnalytics.pickleBallsLogProvider?.getLogger("pickleballs").emit({
      context:
        context?.traceId && context.spanId
          ? trace.setSpanContext(ROOT_CONTEXT, {
              traceId: context.traceId,
              spanId: context.spanId,
              traceFlags: TraceFlags.SAMPLED,
            })
          : undefined,
      severityText: level,
      severityNumber: {
        info: SeverityNumber.INFO,
        warn: SeverityNumber.WARN,
        error: SeverityNumber.ERROR,
        debug: SeverityNumber.DEBUG,
      }[level],
      body: redactSecrets(body).slice(0, 16_000),
      attributes: Object.fromEntries(
        Object.entries(attributes)
          .filter(([, v]) => v != null)
          .map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : v]),
      ) as Record<string, string | number | boolean>,
    });
  } catch {
    /* Fail open, never recursively log exporter errors. */
  }
}
export async function shutdownLogs() {
  try {
    await globalAnalytics.pickleBallsLogProvider?.shutdown();
  } catch {
    /* Best effort. */
  }
}
