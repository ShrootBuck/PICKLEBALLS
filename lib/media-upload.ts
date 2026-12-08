import { holdAppRefresh } from "@/lib/app-refresh";
import {
  maxMediaCount,
  mediaMimeType,
  uploadTicketSchema,
} from "@/lib/media-policy";
import {
  maxMessageFiles,
  messageUploadSchema,
  type SavedMessageFile,
} from "@/lib/message-file-policy";
import { prepareProofPhoto } from "@/lib/proof-upload";
import { watchRealtime } from "@/lib/watch-realtime";

type UploadState = {
  scope?: string;
  id: string;
  url?: string;
  partSize?: number;
  parts: Set<number>;
  file: File;
  transferred?: boolean;
  finalized: boolean;
};
// A retry in this tab reuses completed chunks, including when the composer closes and reopens.
const uploads = new WeakMap<File, UploadState>();

// Several files, and several chunks of one large video, travel at once so a
// single slow request or round trip never leaves the connection idle.
const fileConcurrency = 3;
const partConcurrency = 3;
const maxAttempts = 5;

async function jsonRequest(
  url: string,
  method: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  const response = await fetch(url, {
    method,
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(120_000)])
      : AbortSignal.timeout(120_000),
    headers: { "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Upload failed. Try again.");
  return data;
}
function putChunk(
  url: string,
  blob: Blob,
  mimeType: string | null,
  progress: (loaded: number) => void,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    // Absolute ceiling for one chunk on a very slow link. Slow but
    // progressing uploads must not time out, so stalls are detected below
    // via missing progress events instead of this timer.
    xhr.timeout = 30 * 60_000;
    if (mimeType) xhr.setRequestHeader("content-type", mimeType);
    let lastProgress = Date.now();
    let done = false;
    const abort = () => xhr.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const cleanup = () => {
      clearInterval(stallTimer);
      signal?.removeEventListener("abort", abort);
    };
    const stallTimer = setInterval(() => {
      // No bytes moved for a full minute: the connection is stuck. Abort so
      // the caller retries this chunk instead of hanging until xhr.timeout.
      if (!done && Date.now() - lastProgress > 60_000) {
        done = true;
        cleanup();
        try {
          xhr.abort();
        } catch {
          // Ignore abort errors; the rejection below carries the failure.
        }
        reject(new Error("Connection stalled. Retrying this chunk."));
      }
    }, 10_000);
    xhr.upload.onprogress = (event) => {
      lastProgress = Date.now();
      progress(event.loaded);
    };
    xhr.onload = () => {
      if (done) return;
      done = true;
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else
        reject(new Error("Upload failed. Retry to resume completed chunks."));
    };
    const onConnectionLost = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("Connection lost. Retry to resume completed chunks."));
    };
    xhr.onerror = onConnectionLost;
    xhr.ontimeout = onConnectionLost;
    xhr.onabort = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("Connection stalled. Retrying this chunk."));
    };
    xhr.send(blob);
  });
}

function isFatalUploadError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /closed|invalid upload part|upload not found|expired|no longer available|sign in|size limit|supported photo|photo or GIF/i.test(
    message,
  );
}

// Run `task` over every item, at most `limit` at a time, and stop starting new
// ones once the signal aborts.
async function inParallel<T>(
  items: T[],
  limit: number,
  signal: AbortSignal,
  task: (item: T, index: number) => Promise<void>,
) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        signal.throwIfAborted();
        const index = next++;
        await task(items[index], index);
      }
    }),
  );
}

// Retry transient failures with jittered backoff; `retrying` lets the caller
// say so while the progress bar holds still.
async function withRetries<T>(
  run: () => Promise<T>,
  signal: AbortSignal,
  retrying: () => void,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (signal.aborted || isFatalUploadError(error) || attempt >= maxAttempts)
        throw error;
      retrying();
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          Math.min(1000 * 2 ** attempt, 10_000) +
            Math.floor(Math.random() * 500),
        ),
      );
    }
  }
}

// Canvas conversion holds a full-size bitmap; one at a time keeps several
// large HEIC photos from exhausting a phone browser's memory.
let conversion = Promise.resolve();
function convertPhoto(file: File) {
  const result = conversion.then(() => prepareProofPhoto(file));
  conversion = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function describe(files: File[], generic: boolean) {
  const videos = files.filter((file) =>
    mediaMimeType(file).startsWith("video/"),
  ).length;
  const noun = generic
    ? "file"
    : videos === files.length
      ? "video"
      : videos
        ? "file"
        : "photo";
  return files.length === 1
    ? `your ${noun}`
    : `${files.length} ${noun === "file" ? "files" : `${noun}s`}`;
}

// Wait for videos to finish encoding, reporting their progress. Realtime
// events fire on every progress write, so there is no polling.
function waitForProcessing(
  ids: string[],
  onProgress: ((message: string, percent?: number) => void) | undefined,
  signal?: AbortSignal,
) {
  const label = ids.length > 1 ? "Processing videos" : "Processing your video";
  onProgress?.(label);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      live.dispose();
      signal?.removeEventListener("abort", aborted);
      if (error) reject(error);
      else resolve();
    };
    const aborted = () =>
      finish(signal?.reason ?? new Error("Upload cancelled."));
    const live = watchRealtime(
      async () => {
        if (settled) return;
        const query = ids.map((id) => `id=${encodeURIComponent(id)}`).join("&");
        // A failed read is retried with backoff by watchRealtime.
        const response = await fetch(`/api/media/status?${query}`, {
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Could not check video processing.");
        const { media } = (await response.json()) as {
          media: {
            ready: boolean;
            progress: number;
            processingError: string | null;
          }[];
        };
        if (settled) return;
        if (media.length !== ids.length)
          return finish(new Error("Upload no longer available."));
        const failed = media.find((item) => item.processingError);
        if (failed?.processingError)
          return finish(new Error(failed.processingError));
        if (media.every((item) => item.ready)) return finish();
        onProgress?.(
          label,
          Math.floor(
            media.reduce(
              (sum, item) => sum + (item.ready ? 100 : item.progress),
              0,
            ) / media.length,
          ),
        );
      },
      (event) => event.type === "media",
    );
    if (signal?.aborted) aborted();
    else signal?.addEventListener("abort", aborted, { once: true });
  });
}

export async function uploadMedia(
  files: File[],
  onProgress?: (message: string, percent?: number) => void,
  options?: {
    deferProcessing?: boolean;
    transferOnly?: boolean;
    directConversationId?: string;
    savedFiles?: SavedMessageFile[];
    signal?: AbortSignal;
  },
) {
  const release = holdAppRefresh();
  const warn = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = "";
  };
  window.addEventListener("beforeunload", warn);
  // One failure stops the rest; anything already uploaded is kept for a retry.
  const stop = new AbortController();
  const signal = options?.signal
    ? AbortSignal.any([options.signal, stop.signal])
    : stop.signal;
  try {
    if (
      !files.length ||
      files.length >
        (options?.directConversationId ? maxMessageFiles : maxMediaCount)
    )
      throw new Error("Choose one to six photos or videos.");
    const scope = options?.directConversationId;
    const label = `Uploading ${describe(files, Boolean(scope))}`;
    // One bar for the whole batch, weighted by size, that never moves back.
    const weights = files.map((file) => Math.max(1, file.size));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const sent = files.map(() => 0);
    const finished = files.map(() => false);
    let shown = 0;
    const report = (message = label) => {
      if (signal.aborted) return;
      const percent = Math.floor(
        (sent.reduce((sum, part, index) => sum + part * weights[index], 0) /
          totalWeight) *
          100,
      );
      shown = Math.max(shown, Math.min(100, percent));
      // Every byte is up; the server is still settling the last files. Once
      // all are settled, the next stage reports itself.
      if (shown < 100) onProgress?.(message, shown);
      else if (finished.includes(false)) onProgress?.("Finishing up…");
    };
    const retrying = () => report("Connection dropped. Retrying…");
    const ids: string[] = [];
    report();

    await inParallel(files, fileConcurrency, signal, async (source, index) => {
      let state = uploads.get(source);
      if (
        state?.scope !== scope ||
        (options?.savedFiles?.[index] &&
          !state?.id.endsWith(options.savedFiles[index].uploadKey))
      )
        state = undefined;
      const resumed = Boolean(state?.finalized);
      if (!state) {
        const file =
          !scope && source.type.startsWith("image/")
            ? await convertPhoto(source)
            : source;
        signal.throwIfAborted();
        const mimeType = scope ? file.type : mediaMimeType(file);
        const input = scope
          ? messageUploadSchema.safeParse({
              mimeType,
              sizeBytes: file.size,
              fileName: source.name,
              directConversationId: scope,
              uploadKey:
                options?.savedFiles?.[index]?.uploadKey ?? crypto.randomUUID(),
            })
          : uploadTicketSchema.safeParse({ mimeType, sizeBytes: file.size });
        if (!input.success)
          throw new Error(
            scope
              ? "Attach up to 10 nonempty files, each at most 1 GB."
              : "Use a photo or GIF up to 100 MB, or a video up to 5 GB.",
          );
        const ticket = await jsonRequest(
          "/api/media",
          "POST",
          { ...input.data, directConversationId: scope },
          signal,
        );
        state = {
          ...ticket,
          scope,
          file,
          parts: new Set(),
          finalized: ticket.finalized ?? false,
        };
        uploads.set(source, state as UploadState);
      }
      const current = state as UploadState;
      const size = current.file.size || 1;
      if (scope && current.partSize && !current.finalized) {
        const progress = await jsonRequest(
          `/api/media/${current.id}`,
          "PATCH",
          { resume: true },
          signal,
        );
        current.parts = new Set<number>(progress.parts);
        current.finalized = progress.finalized;
      }
      if (!current.finalized && !current.transferred) {
        if (current.partSize) {
          const partSize = current.partSize;
          const partBytes = (part: number) =>
            Math.min(partSize, current.file.size - (part - 1) * partSize);
          const inFlight = new Map<number, number>();
          const update = () => {
            let bytes = 0;
            for (const part of current.parts) bytes += partBytes(part);
            for (const loaded of inFlight.values()) bytes += loaded;
            sent[index] = Math.max(sent[index], Math.min(1, bytes / size));
            report();
          };
          update();
          const remaining = Array.from(
            { length: Math.ceil(current.file.size / partSize) },
            (_, offset) => offset + 1,
          ).filter((part) => !current.parts.has(part));
          await inParallel(remaining, partConcurrency, signal, async (part) => {
            const start = (part - 1) * partSize;
            const chunk = current.file.slice(start, start + partBytes(part));
            await withRetries(
              async () => {
                inFlight.set(part, 0);
                const { url } = await jsonRequest(
                  `/api/media/${current.id}`,
                  "PATCH",
                  { part },
                  signal,
                );
                await putChunk(
                  url,
                  chunk,
                  null,
                  (loaded) => {
                    inFlight.set(part, loaded);
                    update();
                  },
                  signal,
                );
              },
              signal,
              retrying,
            );
            inFlight.delete(part);
            current.parts.add(part);
            update();
          });
        } else {
          await withRetries(
            () =>
              putChunk(
                current.url as string,
                current.file,
                current.file.type,
                (loaded) => {
                  sent[index] = Math.max(sent[index], loaded / size);
                  report();
                },
                signal,
              ),
            signal,
            retrying,
          );
        }
        sent[index] = 1;
        report();
        current.transferred = true;
      }
      if (!current.finalized && !options?.transferOnly) {
        await jsonRequest(
          `/api/media/${current.id}`,
          "POST",
          undefined,
          signal,
        );
        current.finalized = true;
      } else if (
        resumed &&
        current.id.startsWith("v_") &&
        !options?.deferProcessing &&
        !options?.transferOnly
      ) {
        // A retry after a failed encode starts processing again.
        await jsonRequest(
          `/api/media/${current.id}`,
          "POST",
          undefined,
          signal,
        );
      }
      sent[index] = 1;
      finished[index] = true;
      ids[index] = current.id;
      report();
    });
    const videos = ids.filter((id) => id.startsWith("v_"));
    if (!options?.deferProcessing && !options?.transferOnly && videos.length)
      await waitForProcessing(videos, onProgress, signal);
    onProgress?.("Posting…");
    return ids;
  } catch (error) {
    stop.abort(error);
    throw error;
  } finally {
    window.removeEventListener("beforeunload", warn);
    release();
  }
}
