"use client";

import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { VideoPlayer } from "@/components/media/video-player";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function MediaGallery({
  ids,
  legacyProofId,
  compact = false,
}: {
  ids: string[];
  legacyProofId?: string;
  compact?: boolean;
}) {
  const items = ids.length
    ? ids.map((id) => ({
        id,
        video: id.startsWith("v_"),
        src: `/api/media/${id}`,
      }))
    : legacyProofId
      ? [
          {
            id: legacyProofId,
            video: false,
            src: `/api/proofs/${legacyProofId}/image`,
          },
        ]
      : [];
  const scroller = useRef<HTMLDivElement>(null);
  const [slide, setSlide] = useState(0);
  // Slides take the first attachment's shape, so a wide video is not boxed
  // into a tall frame. Clamped between 4:5 portrait and 2:1 landscape.
  const [ratio, setRatio] = useState<number | null>(null);
  const measure = (index: number, width: number, height: number) => {
    if (index === 0 && width > 0 && height > 0)
      setRatio(Math.min(2, Math.max(0.8, width / height)));
  };
  const [selected, setSelected] = useState(0);
  const index = Math.min(selected, Math.max(0, items.length - 1));
  const hasVideo = items.some((item) => item.video);
  useEffect(() => {
    const node = scroller.current;
    if (!node || !hasVideo) return;
    const pause = () => {
      for (const video of node.querySelectorAll("video")) video.pause();
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) pause();
    });
    observer.observe(node);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") pause();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      pause();
    };
  }, [hasVideo]);
  useEffect(() => {
    for (const video of scroller.current?.querySelectorAll("video") ?? []) {
      if (video.dataset.slide !== String(slide)) video.pause();
    }
  }, [slide]);
  if (!items.length) return null;
  function go(next: number) {
    const node = scroller.current;
    if (!node) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    node.scrollTo({
      left: next * node.clientWidth,
      behavior: reduced ? "instant" : "smooth",
    });
  }
  return (
    <Dialog>
      <section className="min-w-0" aria-label="Post attachments">
        <div
          ref={scroller}
          className="media-slides"
          onScroll={(event) => {
            const node = event.currentTarget;
            const next = Math.round(
              node.scrollLeft / Math.max(1, node.clientWidth),
            );
            setSlide(next);
          }}
        >
          {items.map((item, i) => (
            <div
              key={item.id}
              className="media-slide"
              style={{
                ...(ratio ? { aspectRatio: String(ratio) } : {}),
                ...(compact ? { maxHeight: 300 } : {}),
              }}
            >
              {item.video ? (
                <>
                  <VideoPlayer
                    src={item.src}
                    slide={i}
                    active={slide === i}
                    label={`Video ${i + 1} of ${items.length}`}
                    onSize={(size) => measure(i, size.width, size.height)}
                  />
                  <DialogTrigger
                    render={
                      <Button
                        variant="secondary"
                        size="icon"
                        className="absolute top-3 right-3"
                      />
                    }
                    aria-label={`View full video ${i + 1} of ${items.length}`}
                    onClick={() => {
                      for (const video of scroller.current?.querySelectorAll(
                        "video",
                      ) ?? [])
                        video.pause();
                      setSelected(i);
                    }}
                  >
                    <Maximize />
                  </DialogTrigger>
                </>
              ) : (
                <DialogTrigger
                  render={
                    <Button variant="ghost" className="media-slide-trigger" />
                  }
                  aria-label={`View full photo ${i + 1} of ${items.length}`}
                  onClick={() => setSelected(i)}
                >
                  {/* biome-ignore lint/performance/noImgElement: private authenticated media */}
                  <img
                    src={item.src}
                    // Feeds load a copy sized for the slide; the viewer opens the full photo.
                    srcSet={
                      ids.length
                        ? `${item.src}?w=480 480w, ${item.src}?w=1280 1280w, ${item.src} 4096w`
                        : undefined
                    }
                    sizes={
                      compact ? "240px" : "(min-width: 640px) 640px, 100vw"
                    }
                    loading="lazy"
                    decoding="async"
                    // An image can finish loading before hydration attaches onLoad.
                    ref={(node) => {
                      if (node?.complete && node.naturalWidth)
                        measure(i, node.naturalWidth, node.naturalHeight);
                    }}
                    onLoad={(event) =>
                      measure(
                        i,
                        event.currentTarget.naturalWidth,
                        event.currentTarget.naturalHeight,
                      )
                    }
                    alt={`Proof attachment ${i + 1}`}
                  />
                </DialogTrigger>
              )}
            </div>
          ))}
        </div>
        {items.length > 1 && (
          <div className="media-position">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous attachment"
              disabled={slide === 0}
              onClick={() => go(slide - 1)}
            >
              <ChevronLeft />
            </Button>
            <output className="px-2 text-xs text-muted-foreground tabular-nums">
              {slide + 1} / {items.length}
            </output>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next attachment"
              disabled={slide === items.length - 1}
              onClick={() => go(slide + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </section>
      <DialogContent
        className="media-viewer"
        onKeyDown={(event) => {
          if (event.target instanceof HTMLVideoElement) return;
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            setSelected(Math.max(0, index - 1));
          }
          if (event.key === "ArrowRight") {
            event.preventDefault();
            setSelected(Math.min(items.length - 1, index + 1));
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            Attachment {index + 1} of {items.length}
          </DialogTitle>
        </DialogHeader>
        {items[index].video ? (
          <VideoPlayer
            key={items[index].id}
            src={items[index].src}
            eager
            label="Full video evidence"
          />
        ) : (
          // biome-ignore lint/performance/noImgElement: private authenticated media
          <img src={items[index].src} alt={`Full attachment ${index + 1}`} />
        )}
        <div className="flex items-center justify-between gap-3">
          <Button
            nativeButton={false}
            variant="outline"
            size="sm"
            render={
              <a
                href={items[index].src}
                target="_blank"
                rel="noreferrer"
                aria-label="Open full attachment"
              >
                Open full attachment
              </a>
            }
          >
            <ExternalLink data-icon="inline-start" /> Open full attachment
          </Button>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Previous full attachment"
              disabled={index === 0}
              onClick={() => setSelected(index - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Next full attachment"
              disabled={index === items.length - 1}
              onClick={() => setSelected(index + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
