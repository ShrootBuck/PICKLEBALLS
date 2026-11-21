# Photo and video pipeline

Everything runs on the home server: the browser uploads to Garage (S3-compatible storage), the worker container processes files with sharp and FFmpeg, and the web container checks access and streams bytes. No cloud services are involved.

## What is stored for each upload

| Object                                             | Key                             | Served? |
| -------------------------------------------------- | ------------------------------- | ------- |
| Original, exactly as uploaded                      | `originals/<id>/…`              | Never   |
| Photo, full size (WebP, up to 4096 px, quality 90) | `media/<id>/<run>/photo.webp`   | Viewer  |
| Photo copies (480 and 1280 px wide)                | `media/<id>/<run>/w480.webp` …  | Feeds   |
| Video, source quality (H.264/AAC MP4)              | `media/<id>/<run>/video.mp4`    | Player  |
| Video renditions (1080p and 720p)                  | `media/<id>/<uuid>/1080p.mp4` … | Player  |
| Video poster (WebP, up to 1280 px)                 | `media/<id>/<run>/poster.webp`  | Player  |

`MediaUpload` records `objectKey` (the full-size file), `width` and `height`, `originalKey`, and `variants` (the smaller copies with their sizes). `variantsAt` is set once every smaller copy exists.

Originals are kept so a future change to quality, codecs or sizes can be re-run over old uploads. They are private, are never sent to a browser, and are deleted with their upload. Uploads from before this pipeline have no original (it was discarded at the time); they keep their existing files and gain smaller copies made from those. HEIC photos are converted to JPEG in the browser before upload (the server cannot decode HEIC), at up to 4096 px, so their kept original is that JPEG.

## Photos

The browser uploads to a staging key and calls `POST /api/media/<id>`. The web server queues a `process-image` job and holds the request until the worker has published the photo, so clients see the same synchronous answer as before. The worker decodes the upload once, writes the original, the full-size WebP and the smaller copies, then switches the database row and removes the staging object.

If the worker does not pick the job up within 20 seconds (it is restarting, mid-deploy, or not configured locally), the web server processes the photo itself. Both paths run the same code and only one can publish.

The gallery asks for `/api/media/<id>?w=480` or `?w=1280` through `srcset`; the route returns the smallest copy at least that wide, or the full photo. The full-screen viewer loads `/api/media/<id>`.

## Videos

The browser uploads in 8 MiB parts and finalizes; the worker's `process-media` job then:

1. Downloads the upload to local disk once.
2. Takes a poster about one second in.
3. Encodes one H.264/AAC MP4 at source resolution, frame rate and frame timing (`-fps_mode passthrough`), so 4K, 120/240 fps and variable-frame-rate time-lapses keep every frame. The only rate control is a 10 Mbps peak (`-maxrate 10M -bufsize 20M`) around x264's default quality (CRF 23). Rotation is applied, pixels are made square, HDR is tone-mapped to SDR and metadata such as location is stripped. The index is at the front (`+faststart`).
4. Uploads the result, probes it, and only then switches the database row. A failed attempt keeps the upload for retry and removes its own outputs.
5. Copies the upload to `originals/` and deletes the staging object.

The post is published when this full-quality file is ready. There is no quick preview encode.

Afterwards a background `process-media` job makes 1080p and 720p renditions for videos large enough to benefit (short side at least 1.2 times the rendition's). Renditions are capped at 60 fps and 6 or 3 Mbps so phones can decode them, which the source-quality file cannot promise (4K at 120 fps needs H.264 level 6.x). They are encoded from the original.

The player fetches a ticket from `/api/media/<id>?playback=1` listing every playable file with its size, and loads the smallest one that fills the player on that screen (the smallest of all with Data Saver or a very slow connection). Entering fullscreen switches up to a sharper file if one is needed. Until renditions exist, or for a video too small to need them, it plays the full-quality file.

## One encode at a time

FFmpeg has no CPU or thread cap: an encode may use every core. To keep the rest of the app responsive:

- Video work shares one queue. New video encodes and background copies are both `process-media` jobs, and the worker runs one at a time in the order they were queued. A new video upload joins the back of that queue; it does not jump ahead of or interrupt copies already waiting.
- FFmpeg runs at a lower process priority than the worker itself, and the worker container carries a low CPU weight (see `docs/self-hosting.md`), so web and Postgres win when cores are contended.

Photos use their own `process-image` queue, one at a time, so a photo post never waits behind video work.

Every five minutes `recover-media-posts` re-queues pending posts, archives any original still in staging, and queues a background job for every published upload that still lacks smaller copies. Uploads already queued are skipped, so the first sweep after a deploy queues the whole backlog at once and later sweeps only add what was interrupted. The worker logs how many uploads remain. A background job that fails three times is left alone; `variantAttempts` on the row records that. A worker restart does not count as a failure.

## Delivery

`/api/media/<id>` checks membership on every request and streams from Garage without buffering. Videos are served with byte ranges. Versioned video URLs (`?v=<hash of the object key>`), photos and posters are cached privately for a year; a `?w=` photo URL is cached for five minutes until its smaller copies exist. Direct-message attachments are never cached.

## Local development

Photos work with no worker: the web server processes them itself. Videos need the queue: set `BACKGROUND_BACKEND=postgres` in `.env` and run `bun run dev:worker` beside `bun run dev`, with `ffmpeg` and `ffprobe` on `PATH`.

## Verification

- `bun run test` covers size selection and playback tickets.
- `bun run test:media` encodes landscape, 240 fps, portrait and rotated sources and the 720p renditions, and checks resolution, frame count, duration, faststart layout, seeking, posters and cancellation.
- `bun scripts/test-integration.ts --media-only` runs multipart upload, video publication, kept originals, renditions, photo processing and cleanup-failure regressions against disposable Postgres and storage.
- `bun run test:fixture --video` serves a browser fixture at `http://localhost:3318/login`; `bun run test:browser media` (add `--webkit` for Safari's engine) asserts playback, looping, seeking, authorization and recovery.
