"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useBannerClock, useBanners } from "@/lib/banner-client";
import {
  type Banner,
  type BannerSnapshot,
  bannerDismissalKey,
  bannerStatus,
  bannerTextColor,
} from "@/lib/banner-types";

export function BannerStrip({
  banner,
  onDismiss,
}: {
  banner: Pick<Banner, "message" | "color" | "dismissible">;
  onDismiss?: () => void;
}) {
  return (
    <Alert
      role="status"
      className="rounded-none border-0 px-14 py-3 font-sans font-normal"
      style={{
        backgroundColor: banner.color,
        color: bannerTextColor(banner.color),
      }}
    >
      <AlertDescription
        className="min-w-0 text-center whitespace-pre-wrap [overflow-wrap:anywhere]"
        style={{ color: "inherit" }}
      >
        {banner.message}
      </AlertDescription>
      {banner.dismissible ? (
        <Button
          type="button"
          variant="plain"
          size="icon-sm"
          className="absolute top-1/2 right-1 size-11 -translate-y-1/2"
          aria-label="Dismiss banner"
          disabled={!onDismiss}
          onClick={onDismiss}
        >
          <X />
        </Button>
      ) : null}
    </Alert>
  );
}

export function GlobalBanners({
  initial,
  signedIn,
}: {
  initial: BannerSnapshot;
  signedIn: boolean;
}) {
  const snapshot = useBanners(initial, "/api/banners", signedIn);
  const now = useBannerClock(snapshot);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [checked, setChecked] = useState<Set<string>>(new Set());
  useEffect(() => {
    const read = () => {
      const keys = snapshot.banners.map(bannerDismissalKey);
      try {
        const stored = keys.filter((key) => localStorage.getItem(key) === "1");
        setDismissed((current) => new Set([...current, ...stored]));
      } catch {
        /* Storage is optional; in-memory dismissal still works. */
      }
      setChecked(new Set(keys));
    };
    read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [snapshot]);
  const active = snapshot.banners.filter(
    (banner) =>
      bannerStatus(banner, now) === "Active" &&
      // Wait for browser storage before showing a dismissible banner, including
      // new versions received through realtime updates.
      (!banner.dismissible ||
        (checked.has(bannerDismissalKey(banner)) &&
          !dismissed.has(bannerDismissalKey(banner)))),
  );
  if (!active.length) return null;
  return (
    <section
      aria-label="Announcements"
      data-slot="global-banners"
      className="max-h-[35%] shrink-0 overflow-y-auto"
    >
      {active.map((banner) => (
        <div key={banner.id} data-banner-id={banner.id}>
          <BannerStrip
            banner={banner}
            onDismiss={() => {
              const key = bannerDismissalKey(banner);
              setDismissed((current) => new Set([...current, key]));
              try {
                localStorage.setItem(key, "1");
              } catch {
                /* Keep the in-memory dismissal. */
              }
            }}
          />
        </div>
      ))}
    </section>
  );
}
