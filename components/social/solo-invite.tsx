"use client";

import { Check, Copy, Share, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSocial } from "@/components/social/social-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { appFetch } from "@/lib/app-refresh";

type InviteLink = { url: string | null };

// Reuses the newest active group link so repeat visits do not pile up links.
async function inviteUrl(circleId: string) {
  const existing = await fetch("/api/admin/invite-links", {
    cache: "no-store",
  });
  if (existing.ok) {
    const links = (await existing.json()) as InviteLink[];
    const url = links.find((link) => link.url)?.url;
    if (url) return url;
  }
  const response = await appFetch("/api/admin/invite-links", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ days: 7, circleId }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    url?: string | null;
    error?: string;
  };
  if (!response.ok || !body.url)
    throw new Error(body.error ?? "Could not make an invite link.");
  return body.url;
}

export function SoloInviteActions() {
  const { circleId, owner } = useSocial();
  const [url, setUrl] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setCanShare(typeof navigator.share === "function");
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!owner)
    return (
      <p className="text-xs text-muted-foreground">
        Only the circle owner can make invite links.
      </p>
    );

  async function load() {
    if (pending) return;
    setPending(true);
    try {
      setUrl(await inviteUrl(circleId));
    } catch (cause) {
      toast.add({
        title:
          cause instanceof Error ? cause.message : "Could not make a link.",
        type: "error",
      });
    } finally {
      setPending(false);
    }
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      input.current?.focus();
      input.current?.select();
      toast.add({
        title: "Link selected. Copy it manually to share.",
        type: "info",
      });
    }
  }

  if (!url)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending} onClick={() => void load()}>
          {pending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <UserPlus data-icon="inline-start" />
          )}
          Get invite link
        </Button>
        <Button
          size="sm"
          variant="ghost"
          nativeButton={false}
          render={<Link href="/admin" />}
        >
          More invite options
        </Button>
      </div>
    );

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Input
        ref={input}
        aria-label="Invite link"
        readOnly
        value={url}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => void copy(url)}>
          {copied ? (
            <Check data-icon="inline-start" />
          ) : (
            <Copy data-icon="inline-start" />
          )}
          {copied ? "Copied" : "Copy link"}
        </Button>
        {canShare && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              navigator
                .share({ title: "Join my circle on Pickle Balls", url })
                .catch(() => undefined)
            }
          >
            <Share data-icon="inline-start" />
            Share
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Anyone with this link can join for the next 7 days.
      </p>
    </div>
  );
}

export function SoloInviteCard() {
  const { solo } = useSocial();
  if (!solo) return null;
  return (
    <section
      aria-labelledby="today-solo-invite"
      className="today-card today-solo-invite"
    >
      <div className="today-card-header">
        <h2 id="today-solo-invite" className="today-card-title">
          It's just you in here
        </h2>
        <UserPlus className="size-4 text-muted-foreground" />
      </div>
      <div className="flex flex-col gap-3 px-[18px] pb-[18px]">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Pickle Balls works best with friends keeping each other honest. Until
          then, you can mark tasks done without posting proof.
        </p>
        <SoloInviteActions />
      </div>
    </section>
  );
}

// Inline nudge for pages that only make sense with other people around.
export function SoloInviteNotice({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { solo } = useSocial();
  if (!solo) return null;
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-5">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {children}
        </p>
      </div>
      <SoloInviteActions />
    </div>
  );
}
