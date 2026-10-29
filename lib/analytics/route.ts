import "server-only";
import { createHash } from "node:crypto";
import { analyticsContext, setAnalyticsTrace } from "@/lib/analytics/context";
import { mutationEvent } from "@/lib/analytics/events";
import { writeLog } from "@/lib/analytics/logs";
import {
  analyticsConfig,
  captureServerEvent,
  getPostHogServer,
} from "@/lib/analytics/server";
import { analyticsProperties } from "@/lib/analytics/shared";

/** Adds observability around the existing handler, preserving auth, response and errors. */
export function instrumentRoute<Args extends [Request, ...unknown[]]>(
  route: string,
  handler: (...args: Args) => Response | Promise<Response>,
) {
  return (...args: Args): Promise<Response> => {
    if (!analyticsConfig()) return Promise.resolve(handler(...args));
    const request = args[0];
    const sessionId = request.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)pb_analytics_session=([0-9a-f-]{36})(?:;|$)/i)?.[1];
    return analyticsContext.run(
      { requestId: crypto.randomUUID(), sessionId, route },
      async () => {
        const started = performance.now();
        let span:
          | ReturnType<
              NonNullable<ReturnType<typeof getPostHogServer>>["startSpan"]
            >
          | undefined;
        try {
          span = getPostHogServer()?.startSpan(`${request.method} ${route}`, {
            kind: "server",
            attributes: {
              "http.request.method": request.method,
              "http.route": route,
            },
          });
          setAnalyticsTrace(span?.traceparent());
        } catch {
          /* Fail open. */
        }
        try {
          const response = await handler(...args);
          try {
            const context = analyticsContext.getStore();
            const input = context?.input;
            const action =
              input && typeof input === "object" && "action" in input
                ? input.action
                : undefined;
            const properties = analyticsProperties({
              method: request.method,
              status: response.status,
              duration_ms: Math.round(performance.now() - started),
              action,
              input: response.ok ? input : undefined,
            });
            writeLog(
              response.status >= 500
                ? "error"
                : response.status >= 400
                  ? "warn"
                  : "info",
              `${request.method} ${route} ${response.status}`,
              { ...properties, input: undefined },
            );
            if (response.ok) {
              const event = mutationEvent(request.method, route);
              if (event && context?.userId) {
                // Durable sends use a stable client ID so retries do not inflate sends.
                const clientId =
                  input &&
                  typeof input === "object" &&
                  "clientId" in input &&
                  typeof input.clientId === "string"
                    ? input.clientId
                    : undefined;
                captureServerEvent(event, {
                  ...properties,
                  ...(clientId
                    ? {
                        $insert_id: createHash("sha256")
                          .update(
                            `${context.userId}:${route}:${event}:${clientId}`,
                          )
                          .digest("hex"),
                      }
                    : {}),
                });
              }
            } else {
              captureServerEvent("api_request_failed", properties);
            }
            span?.setAttribute("http.response.status_code", response.status);
            span?.setStatus(response.status >= 500 ? "error" : "ok");
          } catch {
            /* A capture failure cannot turn a committed mutation into a 500. */
          }
          return response;
        } catch (error) {
          // Next's onRequestError owns exception reporting for uncaught errors.
          try {
            const properties = {
              method: request.method,
              status: 500,
              duration_ms: Math.round(performance.now() - started),
            };
            captureServerEvent("api_request_failed", properties);
            writeLog("error", "Unhandled route failure", properties);
            span?.setStatus("error");
          } catch {
            /* Preserve the original application failure if telemetry fails. */
          }
          throw error;
        } finally {
          try {
            const context = analyticsContext.getStore();
            if (context?.userId)
              span?.setAttribute("posthogDistinctId", context.userId);
            if (context?.sessionId)
              span?.setAttribute("sessionId", context.sessionId);
            if (context?.requestId)
              span?.setAttribute("request_id", context.requestId);
            span?.end();
          } catch {
            /* Never affect a response. */
          }
        }
      },
    );
  };
}
