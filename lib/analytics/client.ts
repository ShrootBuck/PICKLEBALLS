"use client";

import posthog from "posthog-js";
import {
  analyticsEnabled,
  analyticsProperties,
  redactSecrets,
  sanitizeUrl,
} from "@/lib/analytics/shared";

let initialized = false;
export function initializeAnalytics() {
  if (initialized || typeof window === "undefined") return initialized;
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (
    !key ||
    !process.env.NEXT_PUBLIC_POSTHOG_HOST ||
    !analyticsEnabled(
      process.env.NODE_ENV,
      process.env.NEXT_PUBLIC_POSTHOG_ENABLED,
      undefined,
    )
  )
    return false;
  try {
    posthog.init(key, {
      api_host: "/ingest",
      ui_host: "https://us.posthog.com",
      defaults: "2026-08-30",
      capture_pageview: "history_change",
      capture_pageleave: true,
      ip: true,
      autocapture: true,
      person_profiles: "identified_only",
      capture_exceptions: {
        capture_unhandled_errors: true,
        capture_unhandled_rejections: true,
        capture_console_errors: false,
      },
      capture_performance: true,
      capture_dead_clicks: true,
      enable_heatmaps: true,
      disable_surveys: false,
      enable_recording_console_log: false,
      session_recording: {
        maskAllInputs: false,
        maskInputOptions: { password: true },
        blockSelector:
          'input[type="hidden"], input[name*="token" i], input[name*="secret" i], input[autocomplete="one-time-code"], [data-analytics-private], .ph-no-capture',
        maskTextFn: (text) => redactSecrets(text),
        maskInputFn: (text, element) =>
          element?.getAttribute("type") === "password" ||
          /token|secret|password|code/i.test(
            element?.getAttribute("name") ?? "",
          )
            ? "[redacted]"
            : redactSecrets(text),
        maskAttributeFn: (name, value) =>
          /token|secret|password/i.test(name)
            ? "[redacted]"
            : /^(src|href|action)$/.test(name)
              ? sanitizeUrl(value)
              : redactSecrets(value),
        recordHeaders: false,
        recordBody: false,
        maskCapturedNetworkRequestFn: (request) => ({
          ...request,
          name: sanitizeUrl(request.name),
        }),
      },
      logs: {
        captureConsoleLogs: true,
        serviceName: "pickleballs-browser",
        environment: process.env.NODE_ENV,
        beforeSend: (record) => ({
          ...record,
          body: redactSecrets(record.body),
          attributes: record.attributes
            ? (analyticsProperties(
                record.attributes,
              ) as typeof record.attributes)
            : undefined,
        }),
      },
      before_send: (event) => {
        if (!event) return event;
        // Replay snapshots have their own DOM/network masking above. Recursively
        // truncating their rrweb payload would make recordings unplayable.
        if (event.event !== "$snapshot")
          event.properties = {
            ...analyticsProperties(event.properties),
            token: key,
          };
        for (const key of ["$current_url", "$referrer"]) {
          if (typeof event.properties[key] === "string")
            event.properties[key] = sanitizeUrl(event.properties[key]);
        }
        event.properties.environment = process.env.NODE_ENV;
        return event;
      },
    });
    posthog.onFeatureFlags(() => {
      try {
        if (posthog.getFeatureFlag("session-replay-enabled") === false)
          posthog.stopSessionRecording();
        else posthog.startSessionRecording();
      } catch {
        /* Keep the app usable if remote configuration fails. */
      }
    });
    posthog.onSessionId((sessionId) => {
      // biome-ignore lint/suspicious/noDocumentCookie: this non-auth correlation cookie also supports browsers without Cookie Store.
      document.cookie = `pb_analytics_session=${sessionId}; Path=/; SameSite=Lax; Max-Age=86400${location.protocol === "https:" ? "; Secure" : ""}`;
    });
    initialized = true;
    posthog.captureLog({
      body: "Browser observability initialized",
      level: "info",
    });
    return true;
  } catch {
    return false;
  }
}
export function captureClientEvent(
  event: string,
  properties: Record<string, unknown> = {},
) {
  try {
    if (initializeAnalytics())
      posthog.capture(event, analyticsProperties(properties));
  } catch {
    /* Fail open. */
  }
}
export function captureClientException(
  error: unknown,
  properties: Record<string, unknown> = {},
) {
  try {
    if (initializeAnalytics())
      posthog.captureException(error, analyticsProperties(properties));
  } catch {
    /* Fail open. */
  }
}
export function clientFeatureFlag(key: string, fallback: boolean | string) {
  try {
    return initializeAnalytics()
      ? (posthog.getFeatureFlag(key) ?? fallback)
      : fallback;
  } catch {
    return fallback;
  }
}
export { posthog };
