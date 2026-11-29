"use client";

import { Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { pickVideoSource, type VideoSource } from "@/lib/media-variants";
import {
  formatTimelapseDuration,
  type TimelapseSession,
} from "@/lib/timelapse-policy";

type Playback = {
  url: string;
  sources?: VideoSource[];
  timelapse?: TimelapseSession | null;
};

export function VideoPlayer({
  src,
  label,
  slide,
  active = true,
  eager = false,
  onSize,
}: {
  src: string;
  label: string;
  slide?: number;
  active?: boolean;
  eager?: boolean;
  /** Reports the video's frame size as soon as it is known, before playback. */
  onSize?: (size: { width: number; height: number }) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const reportSize = useRef(onSize);
  reportSize.current = onSize;
  const position = useRef(0);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [timelapse, setTimelapse] = useState<TimelapseSession | null>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video || !active) return;
    const controller = new AbortController();
    let playback: Playback | undefined;
    let loading = false;
    let near = eager || attempt > 0;
    let refreshed = false;
    let loaded: VideoSource | undefined;
    const connection = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    const conserve =
      connection?.saveData ||
      ["slow-2g", "2g"].includes(connection?.effectiveType ?? "");
    const alive = () => !controller.signal.aborted;
    const measured = () => {
      if (video.videoWidth && video.videoHeight)
        reportSize.current?.({
          width: video.videoWidth,
          height: video.videoHeight,
        });
    };
    const restore = () => {
      if (position.current > 0 && Number.isFinite(video.duration))
        video.currentTime = Math.min(
          position.current,
          Math.max(0, video.duration - 0.1),
        );
    };
    // The smallest file that still fills the player, or the whole screen once
    // the video is fullscreen.
    const choose = (ticket: Playback) => {
      const fullscreen = document.fullscreenElement === video;
      return pickVideoSource(
        ticket.sources ?? [],
        fullscreen
          ? { width: window.screen.width, height: window.screen.height }
          : { width: video.clientWidth, height: video.clientHeight },
        window.devicePixelRatio || 1,
        conserve,
      );
    };
    const load = (ticket: Playback, source: VideoSource | undefined) => {
      const resume = !video.paused;
      position.current = video.currentTime || position.current;
      loaded = source;
      video.preload = conserve ? "none" : "metadata";
      video.src = source?.url ?? ticket.url;
      video.load();
      if (resume) void video.play().catch(() => {});
    };
    const start = async (force = false) => {
      if (loading || !alive() || (!force && playback)) return;
      loading = true;
      try {
        const response = await fetch(`${src}?playback=1`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Video unavailable.");
        const ticket: Playback = await response.json();
        if (!alive()) return;
        playback = ticket;
        setTimelapse(ticket.timelapse ?? null);
        const full = ticket.sources?.[0];
        if (full) reportSize.current?.(full);
        load(ticket, choose(ticket));
      } catch {
        if (alive()) setFailed(true);
      } finally {
        loading = false;
      }
    };
    const play = () => {
      for (const other of document.querySelectorAll("video"))
        if (other !== video) other.pause();
      if (!playback) void start(true);
    };
    const seek = () => {
      position.current = video.currentTime;
    };
    const error = () => {
      if (!alive()) return;
      // A load can fail after sleep or a dropped connection. Reload it once.
      if (!refreshed) {
        refreshed = true;
        void start(true);
      } else setFailed(true);
    };
    // Going fullscreen may need a sharper file than the feed did. Never step
    // down afterwards: that would rebuffer for no visible gain.
    const fullscreen = () => {
      if (!playback || !loaded) return;
      const next = choose(playback);
      if (next && next.width > loaded.width) load(playback, next);
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") video.pause();
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        near = entry.isIntersecting;
        if (near) {
          video.poster = `${src}?poster=1`;
          void start();
        } else video.pause();
      },
      { rootMargin: "250px 0px" },
    );
    observer.observe(video);
    video.addEventListener("loadedmetadata", restore);
    video.addEventListener("loadedmetadata", measured);
    video.addEventListener("play", play);
    video.addEventListener("seeking", seek);
    video.addEventListener("error", error);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", fullscreen);
    if (eager || attempt > 0) void start();
    return () => {
      position.current = video.currentTime || position.current;
      controller.abort();
      observer.disconnect();
      document.removeEventListener("fullscreenchange", fullscreen);
      document.removeEventListener("visibilitychange", visibility);
      video.removeEventListener("loadedmetadata", restore);
      video.removeEventListener("loadedmetadata", measured);
      video.removeEventListener("play", play);
      video.removeEventListener("seeking", seek);
      video.removeEventListener("error", error);
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [src, active, eager, attempt]);

  return (
    <>
      {/* biome-ignore lint/a11y/useMediaCaption: member-uploaded evidence has no caption track */}
      <video
        ref={ref}
        data-slide={slide}
        poster={eager ? `${src}?poster=1` : undefined}
        controls
        loop
        playsInline
        preload="none"
        aria-label={label}
      />
      {timelapse && (
        <span
          className="pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 font-medium text-white text-xs backdrop-blur-md"
          title={`Recorded in Pickle Balls from ${new Date(timelapse.startedAt).toLocaleString()} to ${new Date(timelapse.endedAt).toLocaleTimeString()}`}
        >
          <Timer className="size-3.5" aria-hidden />
          Recorded in app · {formatTimelapseDuration(timelapse.activeSeconds)}
        </span>
      )}
      {failed && (
        <Alert className="absolute inset-x-3 bottom-12 w-auto">
          <AlertDescription className="flex items-center justify-between gap-2">
            Video couldn’t load.
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFailed(false);
                setAttempt((value) => value + 1);
              }}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
