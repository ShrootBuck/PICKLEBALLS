"use client";

import { useEffect, useState } from "react";
import { appFetch } from "@/lib/app-refresh";
import { type BannerSnapshot, bannerChangedEvent } from "@/lib/banner-types";
import { watchRealtime } from "@/lib/watch-realtime";

export async function fetchBanners(
  url: string,
  init?: RequestInit,
): Promise<BannerSnapshot> {
  const response = await appFetch(url, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Couldn't load banners. Try again.");
  return result;
}

export function useBanners(
  initial: BannerSnapshot,
  url: string,
  signedIn = true,
) {
  const [snapshot, setSnapshot] = useState(initial);
  useEffect(() => {
    let active = true;
    const live = watchRealtime(
      async () => {
        const next = await fetchBanners(url);
        if (active) setSnapshot(next);
      },
      (event) => event.type === "banners",
      [bannerChangedEvent],
    );
    const resume = () => live.request();
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    // Guests have no authenticated realtime connection. Read while visible;
    // known start/end times still transition locally at the exact boundary.
    const poll = !signedIn ? setInterval(resume, 60_000) : undefined;
    return () => {
      active = false;
      live.dispose();
      clearInterval(poll);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [url, signedIn]);
  return snapshot;
}

export function useBannerClock(snapshot: BannerSnapshot) {
  const [now, setNow] = useState(snapshot.serverTime);
  useEffect(() => {
    const received = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      // The server anchors the schedule, even when the device clock is wrong.
      const current = snapshot.serverTime + performance.now() - received;
      setNow(current);
      const next = Math.min(
        ...snapshot.banners
          .flatMap((banner) => [
            Date.parse(banner.startsAt),
            Date.parse(banner.endsAt),
          ])
          .filter((time) => time > current),
      );
      clearTimeout(timer);
      timer = setTimeout(tick, Math.max(1, Math.min(next - current, 60_000)));
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [snapshot]);
  return now;
}
