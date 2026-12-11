"use client";

import { useEffect, useRef, useState } from "react";
import { type AdUnit, adUnits, bannerForWidth } from "@/lib/web-ads";

export function WebAd({
  placement,
}: {
  placement: "native" | "rectangle" | "banner";
}) {
  const slot = useRef<HTMLElement>(null);
  const [nearby, setNearby] = useState(false);
  const [unit, setUnit] = useState<AdUnit | null>(null);
  useEffect(() => {
    const node = slot.current;
    if (!node) return;
    const visibility = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNearby(true);
        visibility.disconnect();
      },
      { rootMargin: "400px" },
    );
    visibility.observe(node);
    const size = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setUnit(
        placement === "banner"
          ? bannerForWidth(width)
          : placement === "rectangle" && width < 300
            ? "native"
            : placement,
      );
    });
    size.observe(node);
    return () => {
      size.disconnect();
      visibility.disconnect();
    };
  }, [placement]);
  return (
    <aside
      ref={slot}
      aria-label="Advertisement"
      data-web-ad={placement}
      className="flex w-full min-w-0 flex-col items-center gap-1.5"
    >
      {nearby && unit && <AdFrame key={unit} unit={unit} />}
    </aside>
  );
}

function AdFrame({ unit }: { unit: AdUnit }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(0);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(true), 15000);
    function receive(event: MessageEvent) {
      if (
        event.origin !== "null" ||
        event.source !== frame.current?.contentWindow ||
        event.data?.type !== "pb-ad-height"
      )
        return;
      const measured = event.data.height;
      if (!Number.isFinite(measured) || measured < 0) return;
      setHeight(Math.min(600, measured));
    }
    window.addEventListener("message", receive);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("message", receive);
    };
  }, []);
  if (expired && height === 0) return null;
  const size = adUnits[unit];
  return (
    <>
      {height > 0 && (
        <span className="text-xs text-muted-foreground">Advertisement</span>
      )}
      <iframe
        ref={frame}
        title="Advertisement"
        src={`/ad-frame.html?unit=${unit}`}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="origin"
        scrolling="no"
        style={{
          width: size.width || "min(100%, 360px)",
          height: height || size.height || 220,
          border: 0,
        }}
      />
    </>
  );
}
