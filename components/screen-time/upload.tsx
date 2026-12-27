"use client";

import { Check, ChevronDown, ImageUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  UploadStatus,
  useUploadStatus,
} from "@/components/media/upload-status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { holdAppRefresh, requestAppRefresh } from "@/lib/app-refresh";
import { uploadMedia } from "@/lib/media-upload";
import { formatScreenTime } from "@/lib/screen-time";
import { waitForScreenTimeRead } from "@/lib/screen-time-read-client";
import { useDeploymentBlocker } from "@/lib/use-deployment-blocker";

// The composer's screen time step: one screenshot, read by the server, then
// posted to the circle like any other post.
export function ScreenTimeUpload({
  weekStart,
  userId,
  circleId,
  submittedAverage,
  onSaved,
  onBusyChange,
}: {
  weekStart: string;
  userId: string;
  circleId: string;
  submittedAverage: number | null;
  onSaved?: (dailyAverageMinutes: number) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState("");
  const uploadedId = useRef<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [takingLonger, setTakingLonger] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus, uploadPercent] = useUploadStatus();
  const [error, setError] = useState<string | null>(null);
  const [savedAverage, setSavedAverage] = useState<number | null>(null);
  const average = savedAverage ?? submittedAverage;
  const storageKey = `screen-time-read:${userId}:${circleId}:${weekStart}`;
  // A read that finishes after a reconnect still reports back.
  const saved = useRef(onSaved);
  useEffect(() => {
    saved.current = onSaved;
  }, [onSaved]);

  useEffect(() => {
    try {
      setRunId(localStorage.getItem(storageKey));
    } catch {}
  }, [storageKey]);

  useEffect(() => {
    if (!runId) return;
    let disposed = false;
    const controller = new AbortController();
    setReconnecting(false);
    setTakingLonger(false);
    const slowTimer = setTimeout(() => setTakingLonger(true), 60000);
    void waitForScreenTimeRead(runId, controller.signal, (value) => {
      if (!disposed) setReconnecting(value);
    })
      .then((result) => {
        if (disposed) return;
        if ("reading" in result) {
          setSavedAverage(result.reading.dailyAverageMinutes);
          setCaption("");
          setFile(null);
          if (inputRef.current) inputRef.current.value = "";
          uploadedId.current = null;
          requestAppRefresh();
          saved.current?.(result.reading.dailyAverageMinutes);
        } else {
          setError(result.error);
        }
        try {
          localStorage.removeItem(storageKey);
        } catch {}
        setRunId(null);
      })
      .catch(() => {
        // Unmounting stops observation only. The saved read resumes on return.
      });
    return () => {
      disposed = true;
      clearTimeout(slowTimer);
      controller.abort();
    };
  }, [runId, storageKey]);

  useDeploymentBlocker((!!file || !!caption) && !runId);
  const busy = pending || runId !== null;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  async function read() {
    if (!file || busy) return;
    setPending(true);
    setError(null);
    const release = holdAppRefresh();
    try {
      const mediaId =
        uploadedId.current ?? (await uploadMedia([file], setStatus))[0];
      uploadedId.current = mediaId;
      setStatus("Starting screenshot read…");
      const response = await fetch("/api/screen-time/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mediaId,
          weekStart,
          circleId,
          caption: caption.trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error ?? "Could not read this screenshot.");
      if (result.runId) {
        try {
          localStorage.setItem(storageKey, result.runId);
        } catch {}
        setRunId(result.runId);
      } else {
        setSavedAverage(result.reading.dailyAverageMinutes);
        setCaption("");
        setFile(null);
        if (inputRef.current) inputRef.current.value = "";
        uploadedId.current = null;
        requestAppRefresh();
        onSaved?.(result.reading.dailyAverageMinutes);
      }
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Upload failed. Try again.",
      );
    } finally {
      setPending(false);
      setStatus("");
      release();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {average !== null && (
        <p className="flex items-center gap-2 text-sm">
          <Check className="size-4 text-primary" aria-hidden="true" />
          Submitted · {formatScreenTime(average)} per day
        </p>
      )}
      <form
        data-unload-managed
        onSubmit={(event) => {
          event.preventDefault();
          void read();
        }}
        className="flex flex-col gap-4"
      >
        <label className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-input bg-muted/30 p-4 hover:bg-muted/60 focus-within:ring-2 focus-within:ring-ring has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
          <input
            ref={inputRef}
            id="screen-time-image"
            type="file"
            className="sr-only"
            accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
            disabled={busy}
            aria-label={file ? "Change screenshot" : "Choose screenshot"}
            aria-describedby="screen-time-file-help"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              uploadedId.current = null;
              setError(null);
            }}
          />
          <ImageUp
            className="size-6 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="font-medium">
              {file ? "Change screenshot" : "Choose screenshot"}
            </span>
            <span
              id="screen-time-file-help"
              className="truncate text-xs text-muted-foreground"
            >
              {file ? file.name : "Last Week’s Average on your iPhone"}
            </span>
          </span>
        </label>

        <Textarea
          aria-label="Caption (optional)"
          placeholder={
            average === null
              ? "Add a caption (optional)"
              : "New caption (leave blank to keep the current one)"
          }
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          disabled={busy}
          maxLength={500}
        />
        <Button type="submit" disabled={!file || busy}>
          {busy && <Spinner data-icon="inline-start" />}
          {runId
            ? "Reading screenshot…"
            : pending
              ? "Uploading…"
              : average !== null
                ? "Replace screenshot"
                : "Post screenshot"}
        </Button>
        {(status || runId) && (
          <div aria-live="polite" aria-atomic="true">
            {runId ? (
              <p className="text-sm text-muted-foreground">
                {reconnecting
                  ? "Connection interrupted. Reconnecting…"
                  : takingLonger
                    ? "Still reading. Your screenshot is saved."
                    : "Checking your weekly average…"}
              </p>
            ) : (
              <UploadStatus status={status} percent={uploadPercent} />
            )}
          </div>
        )}
      </form>
      <details className="group border-t pt-3 text-xs text-muted-foreground">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm py-1 font-medium hover:text-foreground focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          Where to find your screenshot
          <ChevronDown
            className="size-4 group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <p className="mt-2 leading-relaxed">
          In Settings → Screen Time → See All App &amp; Website Activity, select
          Week and go back one week. Capture “Last Week’s Average” with the
          daily average visible.
        </p>
        <p className="mt-2">PNG, JPEG, WebP, or HEIC/HEIF · Up to 100 MB</p>
      </details>
      {error && (
        <Alert variant="destructive">
          <AlertTitle>Could not finish</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
