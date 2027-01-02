import { expect, test } from "bun:test";
import {
  maxVideoBytes,
  mediaIdsSchema,
  mediaMimeType,
  uploadTicketSchema,
} from "@/lib/media-policy";
import { uploadMedia } from "@/lib/media-upload";

type Progress = [message: string, percent?: number];

// Fake browser globals for one test; returns a restore function.
function fakeBrowser(
  send: (request: {
    url: string;
    body: Blob;
    contentType: string;
    loaded: (bytes: number) => void;
    done: () => void;
  }) => void,
) {
  const saved = ["window", "document", "navigator", "XMLHttpRequest"].map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  const savedFetch = globalThis.fetch;
  class UploadRequest {
    upload: { onprogress?: (event: { loaded: number }) => void } = {};
    status = 200;
    url = "";
    onload?: () => void;
    open(_method: string, url: string) {
      this.url = url;
    }
    contentType = "";
    setRequestHeader(name: string, value: string) {
      if (name === "content-type") this.contentType = value;
    }
    send(body: Blob) {
      send({
        url: this.url,
        body,
        contentType: this.contentType,
        loaded: (bytes) => this.upload.onprogress?.({ loaded: bytes }),
        done: () => this.onload?.(),
      });
    }
  }
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: new EventTarget(),
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { visibilityState: "visible" },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: true },
  });
  Object.defineProperty(globalThis, "XMLHttpRequest", {
    configurable: true,
    value: UploadRequest,
  });
  return () => {
    globalThis.fetch = savedFetch;
    for (const [name, descriptor] of saved)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
  };
}

test("the browser sends the original HEIC or HEIF and the ticket MIME type", async () => {
  for (const type of ["image/heic", "", "application/octet-stream"]) {
    const file = new File(["original"], type ? "IMG.HEIC" : "img.heif", {
      type,
    });
    const mime = type ? "image/heic" : "image/heif";
    const restore = fakeBrowser(({ body, contentType, done }) => {
      expect(body).toBe(file);
      expect(contentType).toBe(mime);
      queueMicrotask(done);
    });
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (url === "/api/media") {
        expect(JSON.parse(String(init.body))).toEqual({
          mimeType: mime,
          sizeBytes: file.size,
        });
        return Response.json({ id: "i_photo", url: "https://upload.example" });
      }
      return Response.json({ ready: true });
    }) as typeof fetch;
    try {
      expect(await uploadMedia([file])).toEqual(["i_photo"]);
    } finally {
      restore();
    }
  }
});

test("a processing video waits for realtime progress, and a retry reuses the upload", async () => {
  let ready = false;
  let failed = false;
  let tickets = 0;
  let uploads = 0;
  let starts = 0;
  const restore = fakeBrowser(({ done }) => {
    uploads++;
    queueMicrotask(done);
  });
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === "/api/media") {
      tickets++;
      return Response.json({ id: "v_test", url: "https://upload.example" });
    }
    if (url.startsWith("/api/media/status?"))
      return Response.json({
        media: [
          {
            ready,
            progress: 25,
            processingError: failed ? "Video processing failed." : null,
          },
        ],
      });
    starts++;
    return Response.json({ id: "v_test", ready });
  }) as typeof fetch;
  try {
    const file = new File(["video"], "test.mp4", { type: "video/mp4" });
    const progress: Progress[] = [];
    const first = uploadMedia([file], (...update) => {
      progress.push(update);
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(progress).toContainEqual(["Processing your video", 25]);
    failed = true;
    window.dispatchEvent(
      new CustomEvent("pb:realtime", { detail: { type: "media" } }),
    );
    await expect(first).rejects.toThrow("Video processing failed.");
    failed = false;
    ready = true;
    expect(await uploadMedia([file])).toEqual(["v_test"]);
    expect(tickets).toBe(1);
    expect(uploads).toBe(1);
    // Finalized once, then restarted once by the retry.
    expect(starts).toBe(2);
  } finally {
    restore();
  }
});

test("files upload together under one bar that only moves forward", async () => {
  const pending: {
    url: string;
    loaded: (bytes: number) => void;
    done: () => void;
  }[] = [];
  const restore = fakeBrowser((request) => pending.push(request));
  let ticket = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === "/api/media")
      return Response.json({
        id: `i_${++ticket}`,
        url: `https://upload.example/${ticket}`,
      });
    return Response.json({ ready: true });
  }) as typeof fetch;
  try {
    const files = [100, 300].map(
      (size, index) =>
        new File([new Uint8Array(size)], `${index}.jpg`, {
          type: "image/jpeg",
        }),
    );
    const progress: Progress[] = [];
    const upload = uploadMedia(files, (...update) => {
      progress.push(update);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pending.map((request) => request.url).sort()).toEqual([
      "https://upload.example/1",
      "https://upload.example/2",
    ]);
    const [small, large] = [...pending].sort((a, b) =>
      a.url.localeCompare(b.url),
    );
    large.loaded(150);
    small.loaded(100);
    small.done();
    large.loaded(100);
    await new Promise((resolve) => setTimeout(resolve, 20));
    large.loaded(300);
    large.done();
    expect(await upload).toEqual(["i_1", "i_2"]);
    const percents = progress
      .filter(([message]) => message === "Uploading 2 photos")
      .map(([, percent]) => percent as number);
    expect(percents).toContain(37);
    expect(percents).toContain(62);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
    expect(progress.at(-1)).toEqual(["Posting…"]);
  } finally {
    restore();
  }
});

test("allow ten mixed attachments and keep photos at 100 MB", () => {
  const ids = Array.from(
    { length: 11 },
    (_, i) => `${i % 2 ? "i" : "v"}_${crypto.randomUUID()}`,
  );
  expect(mediaIdsSchema.safeParse(ids.slice(0, 10)).success).toBe(true);
  expect(mediaIdsSchema.safeParse(ids).success).toBe(false);
  const photo = { mimeType: "image/jpeg", sizeBytes: 100 * 1024 ** 2 };
  expect(uploadTicketSchema.safeParse(photo).success).toBe(true);
  expect(
    uploadTicketSchema.safeParse({ ...photo, sizeBytes: photo.sizeBytes + 1 })
      .success,
  ).toBe(false);
});

test("video limits accept 10 GB exactly and normalize common camera/container extensions", () => {
  expect(maxVideoBytes).toBe(10 * 1024 ** 3);
  expect(
    uploadTicketSchema.safeParse({
      mimeType: "video/mp4",
      sizeBytes: maxVideoBytes,
    }).success,
  ).toBe(true);
  expect(
    uploadTicketSchema.safeParse({
      mimeType: "video/mp4",
      sizeBytes: maxVideoBytes + 1,
    }).success,
  ).toBe(false);
  expect(
    uploadTicketSchema.safeParse({
      mimeType: "image/jpeg",
      sizeBytes: maxVideoBytes,
    }).success,
  ).toBe(false);
  expect(
    mediaMimeType({ name: "Eddie.MKV", type: "application/octet-stream" }),
  ).toBe("video/x-matroska");
});

test("GIFs upload as photos, under the photo size limit", () => {
  expect(
    uploadTicketSchema.safeParse({ mimeType: "image/gif", sizeBytes: 1024 })
      .success,
  ).toBe(true);
  expect(
    uploadTicketSchema.safeParse({
      mimeType: "image/gif",
      sizeBytes: maxVideoBytes,
    }).success,
  ).toBe(false);
});
