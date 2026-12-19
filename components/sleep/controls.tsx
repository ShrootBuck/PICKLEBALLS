"use client";

import { ImageUp, LockKeyhole, Moon, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSocial } from "@/components/social/social-provider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { appFetch } from "@/lib/app-refresh";
import { sleepConsent } from "@/lib/privacy-disclosures";
import { prepareProofPhoto } from "@/lib/proof-upload";
import { formatScreenTime } from "@/lib/screen-time";
import { formatDayShort } from "@/lib/time";
import { useDeploymentBlocker } from "@/lib/use-deployment-blocker";

function endpoint(circleId: string, day: string) {
  return `/api/sleep?circleId=${encodeURIComponent(circleId)}&day=${day}`;
}

export function LogSleep({ logged }: { logged: boolean }) {
  const { openComposer } = useSocial();
  return (
    <Button
      onClick={() => openComposer({ mode: "sleep" })}
      variant={logged ? "outline" : "default"}
    >
      <Moon data-icon="inline-start" />
      {logged ? "Update sleep" : "Log sleep"}
    </Button>
  );
}

export function RemoveSleep({ day }: { day: string }) {
  const { circleId } = useSocial();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground"
      disabled={busy}
      aria-label="Remove sleep entry"
      onClick={async () => {
        if (
          !window.confirm(
            `Remove your sleep duration for ${formatDayShort(day)} from this circle?`,
          )
        )
          return;
        setBusy(true);
        try {
          const response = await appFetch(endpoint(circleId, day), {
            method: "DELETE",
          });
          if (!response.ok) throw new Error();
          toast.add({ title: "Sleep entry removed.", type: "success" });
        } catch {
          toast.add({
            title: "Couldn’t remove this entry. Try again.",
            type: "error",
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      <Trash2 />
    </Button>
  );
}

export function SleepSheet({ onClose }: { onClose: () => void }) {
  const { circleId, day } = useSocial();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(true);
  useDeploymentBlocker(!!file);
  async function share() {
    if (!file || !consent || busy) return;
    setBusy(true);
    setError("");
    try {
      const body = await prepareProofPhoto(file);
      const response = await appFetch(endpoint(circleId, day), {
        method: "POST",
        headers: { "x-sleep-consent": "yes" },
        body,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        setError(result?.error ?? "Couldn’t read this screenshot. Try again.");
        return;
      }
      setFile(null);
      setOpen(false);
      toast.add({
        title: `Shared ${formatScreenTime(result.minutes)} of sleep.`,
        type: "success",
      });
      router.push("/sleep");
    } catch {
      setError(
        "Connection interrupted. Check your sleep entry before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="social-composer"
        overlayClassName="social-composer-overlay"
        showCloseButton={!busy}
      >
        <SheetHeader>
          <SheetTitle>Log sleep</SheetTitle>
          <SheetDescription>
            Last night · Woke up {formatDayShort(day)}
          </SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-1">
          <p>
            Capture <strong>Time Asleep</strong> in Apple Health or{" "}
            <strong>Sleep Duration</strong> in Garmin Connect. Show one night
            and crop out anything private.
          </p>
          <label className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-input bg-muted/30 p-4 hover:bg-muted/60 focus-within:ring-2 focus-within:ring-ring">
            <input
              className="sr-only"
              type="file"
              disabled={busy}
              accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
              aria-label={file ? "Change screenshot" : "Choose screenshot"}
              onChange={(event) => {
                const selected = event.target.files?.[0];
                event.target.value = "";
                const tooLarge = selected && selected.size > 10 * 1024 * 1024;
                setError(tooLarge ? "Choose a screenshot up to 10 MB." : "");
                setFile(tooLarge ? null : (selected ?? null));
                setConsent(false);
              }}
            />
            <ImageUp className="size-6 shrink-0 text-primary" />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="font-medium">
                {file ? "Change screenshot" : "Choose screenshot"}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {file?.name ?? "PNG, JPEG, WebP or HEIC · Up to 10 MB"}
              </span>
            </span>
          </label>
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <LockKeyhole className="mt-0.5 size-4 shrink-0" />
            Only your duration goes to your circle. Pickle Balls doesn’t save
            the screenshot.
          </p>
          {file && (
            <label
              htmlFor="sleep-consent"
              className="flex items-start gap-3 text-sm"
            >
              <Checkbox
                id="sleep-consent"
                className="mt-0.5"
                checked={consent}
                onCheckedChange={setConsent}
                disabled={busy}
              />
              {sleepConsent}
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <SheetFooter>
          <Button disabled={busy || !file || !consent} onClick={share}>
            {busy ? (
              <>
                <Spinner />
                Reading screenshot…
              </>
            ) : (
              "Read and share duration"
            )}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
