import type { Instrumentation } from "next";
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initializeLogs, shutdownLogs } = await import(
      "@/lib/analytics/logs"
    );
    const { shutdownAnalytics } = await import("@/lib/analytics/server");
    initializeLogs();
    for (const signal of ["SIGTERM", "SIGINT"] as const)
      process.once(signal, () => {
        void Promise.allSettled([shutdownAnalytics(), shutdownLogs()]);
      });
    const { startRealtimeWebSocketServer } = await import(
      "@/lib/realtime-websocket-server"
    );
    await startRealtimeWebSocketServer();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  _request,
  context,
) => {
  // Keep the import inside the positive runtime branch so Next can omit
  // Node-only dependencies from its Edge instrumentation bundle.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { captureServerException, flushAnalytics } = await import(
      "@/lib/analytics/server"
    );
    captureServerException(error, {
      route: context.routePath,
      route_type: context.routeType,
    });
    await flushAnalytics();
  }
};
