# Photo and video pipeline

Everything runs on the home server: the browser uploads to Garage (S3-compatible storage), the worker container processes files with sharp and FFmpeg, and the web container checks access and streams bytes. No cloud services are involved.

## What is stored for each upload

| Object                                             | Key                             | Served? |
| -------------------------------------------------- | ------------------------------- | ------- |
| Original, exactly as uploaded                      | `originals/<id>/…`              | Never   |
| Photo, full size (WebP, up to 4096 px, quality 90) | `media/<id>/<run>/photo.webp`   | Viewer  |
| Or the upload itself, metadata removed (see below) | `media/<id>/<run>/photo.jpg` …  | Viewer  |
| Photo copies (480 and 1280 px wide)                | `media/<id>/<run>/w480.webp` …  | Feeds   |
| Video, source quality (H.264/AAC MP4)              | `media/<id>/<run>/video.mp4`    | Player  |
| Video renditions (1080p and 720p)                  | `media/<id>/<uuid>/1080p.mp4` … | Player  |
| Video poster (WebP, up to 1280 px)                 | `media/<id>/<run>/poster.webp`  | Player  |

`MediaUpload` records `objectKey` (the full-size file), `width` and `height`, `originalKey`, and `variants` (the smaller copies with their sizes). `variantsAt` is set once every smaller copy exists.

Only new upload tickets set `expireOriginal`. Existing originals and uploads already in flight keep their prior retention policy. Originals are private and never served.

The daily cleanup at 10:30 UTC considers claimed, ready uploads at least 24 hours after all variants finish. It skips pending proofs, unfinished staging cleanup and processing errors. It checks storage for the full file, video poster and required smaller copies, comparing byte lengths where recorded. Missing or unverifiable files leave the original in place for another sweep. A transaction rechecks the published snapshot, clears the original pointer and queues deletion of that exact private key. The durable deletion worker retries failures after restarts. Future renditions can use the processed master once the original expires.

Uploads from before this pipeline have no original (it was discarded at the time); they keep their existing files and gain smaller copies made from those. Web and iPhone upload HEIC files unchanged. For HEVC photos, a short-lived server worker decodes the primary image with libheif before sharp creates the sanitized WebP and feed sizes. Earlier web uploads keep the JPEG the browser sent at the time.

## Photos

The client uploads to a staging key and calls `POST /api/media/<id>`. The web server queues a `process-image` job and holds the request until the worker has published the photo, so clients see the same synchronous answer as before. The worker decodes the upload once, writes the original, the full-size WebP and the smaller copies, then switches the database row and removes the staging object.

A re-encode can never look better than its source, so the full-size photo is the upload itself when that is smaller than the WebP and already fits: a JPEG, PNG, GIF or WebP that needs no rotation or resizing and is not CMYK. Its metadata (EXIF, XMP, IPTC, comments, embedded thumbnails and anything after the image data, such as gain maps) is removed without touching the pixels, and the result must decode at the recorded size. JPEG color profiles are kept. Anything the stripper does not fully understand, such as arithmetic-coded JPEG, falls back to the WebP. The smaller copies are always WebP. See `lib/image-metadata.ts`.

If the worker does not pick the job up within 20 seconds (it is restarting, mid-deploy, or not configured locally), the web server processes the photo itself. Both paths run the same code and only one can publish.

The gallery asks for `/api/media/<id>?w=480` or `?w=1280` through `srcset`; the route returns the smallest copy at least that wide, or the full photo. The full-screen viewer loads `/api/media/<id>`.

## Videos

The browser uploads in 8 MiB parts and finalizes; the worker's `process-media` job then:

1. Downloads the upload to local disk once.
2. Takes a poster about one second in.
3. Encodes one H.264/AAC MP4 at source resolution, frame rate and frame timing. A 240 kHz encoder clock with `-fps_mode passthrough` keeps distinct timestamps even when a 30 fps intro leads into 120 fps footage. Quality is CRF 20 with the medium preset. A peak bitrate ceiling (`-maxrate`, twice that as `-bufsize`) only binds on footage that is hard to compress; it scales with pixels per second, never below 10 Mbps or above 50 Mbps. FFmpeg forces a keyframe at each two-second mark, independent of frame rate. Rotation is applied, pixels are made square, HDR is tone-mapped to SDR and metadata such as location is stripped. The index is at the front (`+faststart`).
4. Keeps the smaller file. If the encode is larger than the upload and the upload already plays everywhere (8-bit 4:2:0 H.264 in Baseline, Main or High profile, square pixels, even dimensions, no rotation, no HDR, progressive, silent or mono/stereo AAC-LC audio, keyframes at most five seconds apart), the upload is rewrapped into MP4 without re-encoding (`-c copy`, metadata and chapters dropped, `+faststart`) and published instead. Uploads that were already compressed elsewhere, like clips saved from messaging apps, are the usual case.
5. Uploads the result, probes it, and only then switches the database row. A failed attempt keeps the upload for retry and removes its own outputs.
6. Copies the upload to `originals/` and deletes the staging object.

The post is published when this full-quality file is ready. There is no quick preview encode.

For check-ins, replies, and reviews with a video, the browser hands off the post and all attachment IDs after sending the files. The server verifies the uploads and saves the pending post before acknowledging it. The browser can close after that confirmation. The worker finishes the attachments and publishes the post through the usual permission checks and write transaction. Failed submissions appear under the author’s processing posts, where they can retry or remove them. Task proofs use the existing deadline-aware pending proof queue.

Afterwards a background `process-media` job makes 1080p and 720p renditions for videos large enough to benefit (short side at least 1.2 times the rendition's). Each rendition keeps the first frame in each 1/60-second interval of the original. This caps fast sections even when the average is below 60 fps and leaves slower footage at its original cadence. The bitrate ceiling scales with resolution (at least 4 Mbps). The full-resolution file can still exceed a phone's decoding capabilities (4K at 120 fps needs H.264 level 6.x).

The player fetches a ticket from `/api/media/<id>?playback=1` listing every playable file with its size, and loads the smallest one that fills the player on that screen (the smallest of all with Data Saver or a very slow connection). Entering fullscreen switches up to a sharper file if one is needed. Until renditions exist, or for a video too small to need them, it plays the full-quality file.

## One encode at a time

FFmpeg has no CPU or thread cap: an encode may use every core. To keep the rest of the app responsive:

- Video work shares one queue. New video encodes and background copies are both `process-media` jobs, and the worker runs one at a time in the order they were queued. A new video upload joins the back of that queue; it does not jump ahead of or interrupt copies already waiting.
- FFmpeg runs at a lower process priority than the worker itself, and the worker container carries a low CPU weight (see `docs/self-hosting.md`), so web and Postgres win when cores are contended.

Photos use their own `process-image` queue, one at a time, so a photo post never waits behind video work.

Every five minutes `recover-media-posts` re-queues pending posts, archives any original still in staging, and queues a background job for every published upload that still lacks smaller copies. Uploads already queued are skipped, so the first sweep after a deploy queues the whole backlog at once and later sweeps only add what was interrupted. The worker logs how many uploads remain. A background job that fails three times is left alone; `variantAttempts` on the row records that. A worker restart does not count as a failure.

## Delivery

`/api/media/<id>` checks membership on every request and streams from Garage without buffering. Videos are served with byte ranges. Versioned video URLs (`?v=<hash of the object key>`), photos and posters are cached privately for a year; a `?w=` photo URL is cached for five minutes until its smaller copies exist. Stored proof photos appear in the same media list under `proof_<postId>`. The server checks circle membership and post visibility before returning the original photo. New uploads use regular image or video IDs.

## Local development

Photos work with no worker: the web server processes them itself. Videos need the queue: set `BACKGROUND_BACKEND=postgres` in `.env` and run `bun run dev:worker` beside `bun run dev`, with `ffmpeg` and `ffprobe` on `PATH`.

## Verification

- `bun run test` covers HEIC uploads and decoding, size selection, playback tickets, lossless metadata removal for each kept photo format, and when a photo upload is kept or re-encoded.
- `bun run test:media` encodes landscape, 240 fps, portrait and rotated sources and the 720p renditions, and checks resolution, frame count, duration, faststart layout, seeking, posters and cancellation. It also checks that an already playable upload is rewrapped without its metadata when that is smaller, and that sparse keyframes or 10-bit video keep the encode.
- `bun scripts/test-integration.ts --media-only` runs multipart upload, video publication, kept originals, renditions, photo processing and cleanup-failure regressions against disposable Postgres and storage.
- `bun run test:fixture --video` serves a browser fixture at `http://localhost:3318/login`; `bun run test:browser media` (add `--webkit` for Safari's engine) asserts playback, looping, seeking, authorization and recovery.
- `PB_BROWSER_VIDEO_POSTS=1 bun run test:fixture --video` and `bun run test:browser video-posts` verify that a video submission survives closing desktop and mobile browsers before the worker starts.
