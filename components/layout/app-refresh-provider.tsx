"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { RealtimeProvider } from "@/components/layout/realtime-provider";
import {
  activeMutations,
  refreshBusyEvent,
  refreshEvent,
  routeSnapshotEvent,
} from "@/lib/app-refresh";
import {
  checkDeployment,
  deploymentChangedEvent,
  deploymentPending,
  initializeDeployment,
  installDeploymentRecovery,
} from "@/lib/deployment-client";
import { realtimeCatchUpEvent, subscribeRealtime } from "@/lib/realtime-client";
import { refreshesRoute } from "@/lib/realtime-resources";
import type { RealtimeEvent } from "@/lib/realtime-types";
import { RefreshScheduler } from "@/lib/refresh-scheduler";

export function AppRefreshProvider({
  children,
  userId,
  version,
  release,
}: {
  children: React.ReactNode;
  userId: string | null;
  version: string;
  release: string | null;
}) {
  const originalRelease = useRef(release);
  useEffect(() => {
    initializeDeployment(originalRelease.current);
    return installDeploymentRecovery();
  }, []);
  return (
    <RealtimeProvider userId={userId}>
      <RefreshDriver version={version} />
      {children}
    </RealtimeProvider>
  );
}

function RefreshDriver({ version }: { version: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const currentPath = useRef(pathname);
  const [pending, startTransition] = useTransition();
  const scheduler = useRef<RefreshScheduler | null>(null);
  const currentVersion = useRef(version);
  const startedVersion = useRef(version);
  useEffect(() => {
    currentPath.current = pathname;
  }, [pathname]);
  useEffect(() => {
    const changed = currentVersion.current !== version;
    currentVersion.current = version;
    if (!pending && scheduler.current?.running)
      scheduler.current.complete(version !== startedVersion.current);
    if (changed) window.dispatchEvent(new Event(routeSnapshotEvent));
  }, [pending, version]);

  useEffect(() => {
    let disposed = false;
    const queue = new RefreshScheduler(() => {
      // A socket can reconnect to a newer container. Never feed its RSC into
      // the old page automatically; the deployment coordinator upgrades safely.
      void checkDeployment()
        .then((sameRelease) => {
          if (disposed) return;
          updateBlocked();
          if (!sameRelease) {
            queue.complete(true);
            return;
          }
          if (
            document.visibilityState === "hidden" ||
            !navigator.onLine ||
            activeMutations() > 0
          ) {
            queue.complete(false);
            return;
          }
          startedVersion.current = currentVersion.current;
          startTransition(() => router.refresh());
        })
        .catch(() => {
          if (!disposed) queue.complete(false);
        });
    });
    scheduler.current = queue;
    const updateBlocked = () =>
      queue.setBlocked(
        document.visibilityState === "hidden" ||
          !navigator.onLine ||
          activeMutations() > 0 ||
          deploymentPending(),
      );
    const catchUp = () => {
      updateBlocked();
      queue.request();
    };
    const changed = (event: Event) => {
      const data = (event as CustomEvent<RealtimeEvent>).detail ?? {
        type: "refresh",
      };
      if (refreshesRoute(currentPath.current, data)) queue.request();
    };
    const unsubscribe = subscribeRealtime((event) => {
      if (refreshesRoute(currentPath.current, event)) queue.request();
    });
    updateBlocked();
    window.addEventListener(refreshEvent, changed);
    window.addEventListener(refreshBusyEvent, updateBlocked);
    window.addEventListener(deploymentChangedEvent, updateBlocked);
    window.addEventListener(realtimeCatchUpEvent, catchUp);
    window.addEventListener("offline", updateBlocked);
    document.addEventListener("visibilitychange", updateBlocked);
    return () => {
      disposed = true;
      queue.dispose();
      unsubscribe();
      window.removeEventListener(refreshEvent, changed);
      window.removeEventListener(refreshBusyEvent, updateBlocked);
      window.removeEventListener(deploymentChangedEvent, updateBlocked);
      window.removeEventListener(realtimeCatchUpEvent, catchUp);
      window.removeEventListener("offline", updateBlocked);
      document.removeEventListener("visibilitychange", updateBlocked);
      scheduler.current = null;
    };
  }, [router]);
  return null;
}
