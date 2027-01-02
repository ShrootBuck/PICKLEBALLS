import { requireOptionalNativeModule } from "expo";
import type { ExpoAppMetricsModuleType, ObserveModule } from "expo-observe";
import { Platform } from "react-native";
import { bundleFrames } from "./observe-stack";

function readObserve(): ObserveModule | undefined {
  // Expo Go and older development clients lack the native module.
  if (Platform.OS === "web" || !requireOptionalNativeModule("ExpoObserve"))
    return;
  const { Observe } = require("expo-observe") as typeof import("expo-observe");
  Observe.configure({
    dispatchInDebug: false,
    networkTraces: false,
    errorHandlingEnabled: false,
    // Native exception reasons can include filenames, URLs or server responses.
    ignoredEvents: ["native.exception"],
  });

  // The producer API preserves fatal severity and persists fatal reports for
  // next launch. Only our fixed labels and compiled bundle offsets go to it.
  const producer =
    requireOptionalNativeModule<ExpoAppMetricsModuleType>("ExpoAppMetrics");
  if (producer && !__DEV__ && typeof ErrorUtils !== "undefined") {
    const previous = ErrorUtils.getGlobalHandler();
    ErrorUtils.setGlobalHandler((error, isFatal) => {
      bestEffort(() =>
        producer.reportError({
          source: "global",
          isFatal: Boolean(isFatal),
          message: isFatal
            ? "Fatal JavaScript error"
            : "Unhandled JavaScript error",
          stacktrace: bundleFrames(error),
        }),
      );
      previous(error, isFatal);
    });
  }
  return Observe;
}

// Diagnostics must never change how a screen, request or error handler behaves.
function bestEffort<T>(record: () => T): T | undefined {
  try {
    return record();
  } catch {
    return undefined;
  }
}

const observe = bestEffort(readObserve);

export function markFirstRender() {
  bestEffort(() => observe?.markFirstRender());
}

export function markTaskListInteractive() {
  bestEffort(() => observe?.markInteractive());
}

export function reportTaskListError() {
  bestEffort(() => observe?.reportError("Task list request failed"));
}

// Fixed labels and times only. Never log server messages, routes, IDs or data.
export function reportConnection(status: string, elapsedMs: number) {
  if (status !== "live" && status !== "retry") return;
  bestEffort(() =>
    observe?.logEvent("realtime.connection", {
      attributes: { status, elapsedMs },
    }),
  );
}

export function reportSync(reason: string, elapsedMs: number, reads: number) {
  bestEffort(() =>
    observe?.logEvent("realtime.sync", {
      attributes: { reason, elapsedMs, reads },
    }),
  );
}
