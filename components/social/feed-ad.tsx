"use client";

import { useEffect, useRef } from "react";
import { adsenseClient, adsenseScript } from "@/lib/adsense";

declare global {
  interface Window {
    adsbygoogle?: { push(request: Record<string, never>): unknown };
  }
}

export function FeedAd({ nonce }: { nonce: string }) {
  const requested = useRef(false);
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    try {
      window.adsbygoogle ??= [];
      window.adsbygoogle.push({});
    } catch (error) {
      console.warn("The feed ad could not be requested.", error);
    }
  }, []);

  return (
    <aside
      aria-label="Advertisement"
      className="group w-full min-w-0 has-[[data-ad-status=unfilled]]:hidden"
    >
      <script async nonce={nonce} crossOrigin="anonymous" src={adsenseScript} />
      <span className="mb-2 hidden text-center text-xs text-muted-foreground group-has-[[data-ad-status=filled]]:block">
        Advertisement
      </span>
      {/* Auto sizing rewrites ancestor heights and disables the feed scroller. */}
      <ins
        className="adsbygoogle"
        style={{ display: "block", width: "100%", height: 250 }}
        data-ad-client={adsenseClient}
        data-ad-slot="6685279419"
      />
    </aside>
  );
}
