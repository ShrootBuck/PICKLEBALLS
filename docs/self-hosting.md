# Home server deployment

Production moved to the Ubuntu laptop on September 26, 2026. Coolify project
**Infrastructure**, environment **production**, applications **Pickle Balls Web**, **Pickle Balls Worker**, and **Pickle Balls Static Assets**.

| Component       | Production location                                                            |
| --------------- | ------------------------------------------------------------------------------ |
| Next.js         | Coolify `web` container, standalone Node.js server                             |
| Background jobs | One Coolify `worker` container, pg-boss queue in local Postgres                |
| Database        | PostgreSQL 18.6, database `pickleballs`, persistent Docker volume              |
| Media           | Garage 2.1.0, private bucket `pickleballs-media`, persistent data and metadata |
| Public traffic  | Cloudflare Tunnel to the laptop's Traefik proxy                                |
| Administration  | Coolify at `http://100.118.70.14:8000` over Tailscale                          |

## Realtime

Every signed-in, visible browser tab opens one authenticated WebSocket at
`/api/realtime`. Chat, typing, read receipts, unread badges, shared pages,
notifications and media processing share that
connection. Typing and read acknowledgements travel back over the same socket.
Open conversations subscribe to server-pushed message deltas, including
reactions, deletions, and receipts, without an HTTP read for each change.
Durable message sends retain their existing authenticated HTTP endpoint,
idempotent client IDs, and recoverable outbox. History pagination and the rest
of the app read authorized snapshots when invalidated, with no idle polling.

`instrumentation.ts` starts a private WebSocket listener in the **same Node
process** as Next.js. The listener binds only to `127.0.0.1:3010`. Next's
`beforeFiles` rewrite forwards `/api/realtime` upgrades to it on the existing
public web port. The normal Next standalone server and Docker image still run;
there is no additional container, public port, Redis instance, or cloud service.
`PB_REALTIME_PORT` overrides the loopback port for isolated fixtures (3319).
If overridden in production, set the same value at build time and runtime,
because the rewrite destination is part of the build. The CSP explicitly allows
the WebSocket origin derived from `NEXT_PUBLIC_APP_URL`.

The web process keeps one dedicated Postgres `LISTEN pickleballs_realtime`
connection using `DIRECT_DATABASE_URL` (falling back to `DATABASE_URL`). This
must be a direct or session-pooled connection, never a transaction pooler.
Both Coolify services use the same database. The `realtime_events` migration
adds triggers, so committed web and worker writes publish automatically;
rolled-back transactions publish nothing. Postgres payloads contain routing
identifiers, not message bodies or private drafts. Private events go only to
their user, and circle delivery checks current membership. Subscribed thread
snapshots use the same conversation authorization as the HTTP API. Session
revocation closes the socket, expiry is checked during commands and snapshots,
and idle sessions are checked every minute.

The upgrade requires an allowed browser Origin and a valid Better Auth cookie.
Connection, command, subscription, input-size, and outgoing-buffer limits keep
slow or abusive clients bounded. Cookies and tokens never go in socket URLs.
The server sends native ping/pong heartbeats and a browser-visible ping every
15 seconds. The client detects silent stalls, reconnects with exponential
backoff and jitter, and resubscribes from its last database revision. Hidden or
offline tabs close their connection and resync on return. Typing is ephemeral,
rate limited, contains no draft text, and expires after six seconds.

Keep the existing Cloudflare Tunnel route to `http://localhost:80` and enable
WebSockets for the zone. Traefik forwards the upgrade automatically. The exact
`/api/realtime` router in `deploy/traefik-realtime.yml` can remain installed in
Coolify's **Proxy > Dynamic Configurations** as `pickleballs-realtime.yml`.
It references the generated web service, preserving rolling discovery; update
that reference if the Coolify web application is recreated. The existing
Cloudflare **Pickle Balls realtime: bypass cache** rule can also remain:

```text
(http.host eq "pickle-balls.com" and http.request.uri.path eq "/api/realtime")
```

See Cloudflare's [WebSocket guidance](https://developers.cloudflare.com/network/websockets/).
An authenticated normal HTTP GET returns 426 (upgrade required); the public
route still rejects unsigned requests with 401. Verify a real authenticated
**101 Switching Protocols** connection through the public hostname after a
release, then typing, message delivery, receipts, and recovery across two
browsers. A health response or a successful local socket is not production
transport verification.

Notifications are invalidations, not a durable event log. Connection setup,
reconnect, or returning to a hidden tab reads fresh authorized snapshots.
Subscribed chat catches up through every page of database revisions. The
server coalesces bursts, retains changes arriving during reads, and retries
failed snapshots. Read acknowledgements are monotonic, so a lost socket reply
can safely fall back to HTTP. A dropped database listener closes sockets to
force a resync, including when Coolify replaces a container during a deploy.

Run `bun run test:integration` for transaction, privacy, membership, session,
and actual WebSocket checks. With `bun run test:fixture --video` running, use
`bun run test:browser realtime` and `bun run test:browser realtime --webkit`
for socket frames, multi-user delivery, idle traffic, and recovery. Run
`bun run test:browser messages` and `bun run test:browser messages-reliability`
for messaging and outbox behavior.

`pickle-balls.com` and `*.pickle-balls.com` route to `http://localhost:80` in the
tunnel. HTTPS terminates at Cloudflare; the connection to cloudflared is encrypted.
Public media uses `https://s3.pickle-balls.com` with signed URLs. Postgres and
Garage's admin API have no published host ports or public application routes.
Garage's required auxiliary template hostnames are `garage-web.localhost` and
`garage-admin.localhost`, with no public DNS or tunnel route.

The ad frame runs at `https://ads.pickle-balls.com/ad-frame.html`. Install
`deploy/traefik-ads.yml` in the same dynamic configuration directory as the
realtime router. It exposes only the embed and strips credentials before
forwarding. The separate origin lets ad scripts use their own browser storage
while keeping the signed-in page behind the browser's same-origin policy.

The live Traefik file `/data/coolify/proxy/dynamic/pickleballs-media.yml`
comes from `deploy/traefik-media.yml`. Its higher-priority S3 router bypasses
Coolify's generated gzip middleware and sends `Cache-Control: private, no-store,
no-transform`. Keep this route when updating the proxy: compressing MP4 responses
removed their content length, weakened ETags, and caused Cloudflare cache misses
to return full `200` responses to Safari's `Range: bytes=0-1` requests. Correct
playback returns `206`, `Content-Length: 2`, and `Content-Range: bytes 0-1/…`.
The proxy must share Garage's Docker network; update the service hostname in
this file if Garage is recreated with a different resource ID.

Finalized videos use stable `/api/media/<id>?v=<object-version>` URLs. Next.js
checks membership and streams Garage byte ranges without buffering the file.
See `docs/media-delivery.md` for originals, photo sizes and video renditions.
Successful versioned responses use `private, max-age=31536000, immutable,
no-transform`, allowing browser caching while bypassing shared CDN caches.
Images and posters already use private year-long caching. Browsers may evict
media or retain only watched ranges; downloaded copies can remain after logout.
Playback tickets, errors, and unversioned video responses remain uncached.

## Deployments

Push to GitHub `main` to deploy directly through Coolify. No GitHub Actions,
release branches, API token, or manual migration command is required.

Both Docker targets depend on one shared validation stage: Prisma schema
validation, generated Next types, typechecking, and isolated unit tests. Routine
builds do not install or start Postgres and do not replay database history.

Before pushing schema, migration, or deployment-safety changes, run
`bun run test:integration --deploy` locally against disposable Postgres. This
migrates populated legacy data, checks SQL/schema agreement, and runs the three
deployment-safety integration files. Startup migration locking, history integrity,
and rolling compatibility checks still run in production.

Full feature integration, historical migration and FFmpeg encoding suites run
locally when their behavior changes. Destructive schema changes still require
relevant populated-data preservation and rollback tests before pushing. Browser
checks are targeted to the affected UI. Lint also runs locally (`bun run lint`).
The validation image no longer installs FFmpeg; the worker still includes it for
production media processing.

The first build runs validation; the second reuses its successful result.
Shared RUN steps declare the same optional SHA secret mount, preventing Coolify
from injecting different per-app mount lists. They do not consume the SHA or app
secrets. The shared source copy excludes Coolify's generated `docker-compose.yaml`
and `docker-compose.yml`, which differ between apps and releases.

Coolify 4.3.23 also adds temporary container host mappings to Docker builds.
Changing those mappings invalidates RUN layers, including dependency installs.
`deploy/cached-checks.mjs` therefore keeps successful validation receipts in a
locked BuildKit cache mount. Each receipt requires identical source contents and
permissions (including generated Prisma code), frozen dependency lockfile, CPU
architecture, Node/Bun versions, and installed OS package versions. Failures do
not publish receipts. A cleared cache or changed inputs runs checks again.
To force fresh checks, increment `PB_CHECK_CACHE_EPOCH` in the Dockerfile;
`--no-cache` alone does not clear cache mounts. This avoids duplicated tests even
when Coolify misses ordinary layer caching.

Because those host mappings re-run RUN steps on most pushes, every expensive step
keeps its working state in a persistent BuildKit cache mount instead of relying on
layer caching: apt downloads and package lists, Bun's package cache, Prisma's engine
download cache, TypeScript's incremental build info (`pickleballs-tsc`), and
Turbopack's build cache (`.next/cache`). A re-run step then relinks or recompiles
incrementally. Incremental build info only skips re-checking unchanged files; tsc
still checks every changed file and its dependents. These caches live in the
server's Docker build cache and survive Coolify's threshold-based Docker cleanup.
`docker builder prune` clears them; the next build is then slower, not wrong.

The web image is the Next.js standalone server plus only the packages its startup
needs outside the traced bundle: the Prisma CLI for migrations and `pg` for the
deployment lease (`deploy/collect-runtime-modules.mjs`). It does not carry Bun or
the full development dependency tree, so it is about 600 MB rather than 1.6 GB,
which matters because Coolify's image export and unpack step scales with image
size. Keep server-side filesystem access statically scoped (or marked
`turbopackIgnore`) so Next does not trace the whole repository into the bundle.
The worker still runs from source with the full dependency tree and FFmpeg.

Only web compiles Next.js. Docker sets `PB_BUILD_TYPECHECKED=true` after the shared
checks pass to skip Next's duplicate typecheck. Ordinary local Next builds keep
typechecking. Worker packages the checked source directly, without a web compile.
Web compilation failure does not gate an independent worker deployment; this is
not an atomic two-service release. Keep the existing forward-fix policy.

Build checks run with a clean environment, test-only placeholders, and no network
access. Database suites create their disposable database only when run locally.
The release stamp uses a separate read-only bind of the build context so Coolify's generated
release configuration invalidates that cheap step even for docs-only commits,
without invalidating the shared checks or copying generated config into images.

At startup `deploy/migrate.mjs` holds an exclusive Postgres advisory lock while it
checks the checksums of already-applied migrations and runs `prisma migrate deploy`.
Missing or edited deployed SQL refuses startup. Web and worker may build and
roll out independently; their migrations are serialized, not their entire
releases. There is no guaranteed web-first order or atomic two-service switch.
They must remain compatible during the overlap; the compatibility gate below
rejects an unsafe cleanup before applying SQL.
If a migration or readiness check fails, inspect Coolify's deployment logs and
ship a forward fix. Never automatically reverse a production schema migration.

A signed GitHub webhook reaches only
`https://deploy.pickle-balls.com/webhooks/source/github/events/manual`.
Other paths on that hostname return 404; the dashboard remains private.
Coolify builds the repository's Dockerfile with separate `web`, `worker`, and
`assets` targets. Web and worker both watch `main` with **Deploy on push (webhooks)**.
The static asset service only needs redeployment when its Nginx configuration
changes. All three are managed in Coolify.

Web deployments overlap old and new containers. Each new web container applies
its release's Prisma migrations, publishes its immutable build assets, starts
Next.js, and passes `/api/health` (including generated queries for users, tasks,
messages, uploads and notifications) before Coolify
stops the old container. Failed health checks keep the previous release serving.
No host port mappings or fixed container names are configured for web.
Next.js receives SIGTERM and has up to 300 seconds to finish active requests.
This avoids deployment restarts, but a single laptop still has hardware,
network, power and operating-system downtime.

Run exactly one worker replica. Its consistent container name makes Coolify
stop the old worker before starting its replacement. Jobs remain in Postgres
and resume/retry after restart. Video concurrency is one per process.

`SOURCE_COMMIT` is baked into each image as `/app/.release-commit` and becomes
Next.js's deployment ID for version-skew detection. Coolify builds and runs
the checked images on the home server.
A persistent `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is supplied through Coolify
BuildKit secrets. The static service routes `/_next/static` before the web
router and reads `/data/pickleballs/next-static`. New web containers copy their
hashed assets into that shared directory, retaining prior releases for existing
tabs. It contains only public build output, never environment files or uploads.
Older assets are deliberately retained; monitor its disk use before any cleanup.

`/api/health` checks the database and reports the web's baked commit. Web and
worker each share successful database-check results for 30 seconds and combine
concurrent probes into one check. Failed checks are retried on the next request.
The proxy still detects the drain file immediately, outside this cache.
`/api/health?release=1` also returns the worker's readiness and baked commit,
using web's server-only `WORKER_HEALTH_URL`. It returns no internal URL, secrets,
or detailed errors. Ordinary container readiness does not depend on the worker,
so one service can become ready while the other is still deploying.

### Coolify setup

- Web and worker **Resource Limits > Number of CPUs**: `0` (no cap). Video
  encodes may use every core; only one runs at a time. Give the worker a low
  **CPU Weight** (`256` against the default `1024`) so web and Postgres go first
  when cores are contended. A weight is a share under contention, not a limit.
- Server **Advanced > Concurrent builds**: `1`; serialize builds to avoid swapping on the 7.1 GiB laptop while allowing each build to use all CPU cores.
- Web and worker source branch: `main`, commit: `HEAD`, auto-deploy enabled.
- Container health probes: 30-second interval, 5-second timeout, 3 retries, with
  a 10-second web / 60-second worker start period. Coolify waits the full start
  period before its first rollout probe, and web is normally ready within a few
  seconds, so a longer web start period only delays every deploy. New images use `curl`, avoiding
  a Node process startup for every probe. The static service also probes every
  30 seconds. Keep these timings in Coolify aligned if it overrides the image
  check. The legacy `node /app/deploy/healthcheck.mjs` command remains compatible
  with older images; use the image check or a direct curl command for new images.
  Saved Coolify health settings take effect when the container is recreated.
- Keep **Advanced > Source commit availability > Available during build** enabled
  on both. The Dockerfile stamps the commit in a RUN step, supporting either
  BuildKit secret injection or regular build arguments.
- Web runtime `WORKER_HEALTH_URL` uses the worker's stable private Docker hostname
  on port 3001. That port must not be published on the host.
- The GitHub Actions workflow and promotion scripts are removed from the repo.
  The old deployment variable and `codex/production-*` branches are deleted.
- Commit and push changes, then inspect both Coolify
  deployment logs and `/api/health?release=1`. Live configuration alone does not
  prove a release works; the first successful real push is the acceptance check.

Builds may use all CPUs available to their host. Next.js uses
`availableParallelism()` for its worker count, and the Docker build allows Node's
heap to grow to 100% of available memory instead of imposing the old 3 GB cap.
This is an upper bound, not a reservation or a guarantee of 100% utilization;
compilation still has serial and I/O-bound stages. Coolify's application resource
limits apply to running containers, not its Docker build process.

Coolify holds runtime secrets. `NEXT_PUBLIC_APP_URL`,
`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `S3_PUBLIC_ENDPOINT`, and the Server Actions key
are also available at build time. The public storage endpoint is embedded in
CSP. Web, worker, Postgres, and Garage share Coolify's private Docker network.
The canonical app origin is `https://pickle-balls.com`; `www` is intentionally
unsupported. Leave `APP_ALLOWED_ORIGINS` empty unless another app origin is
explicitly required. Mutation checks use public configuration rather than the
internal HTTP container URL or untrusted forwarding headers.

```dotenv
PB_SELF_HOSTED=true
BACKGROUND_BACKEND=postgres
WORKER_SCHEDULES_ENABLED=true
S3_ENDPOINT=http://garage-ekp7vnegd1clc0tzy1hvjar2:3900
S3_PUBLIC_ENDPOINT=https://s3.pickle-balls.com
S3_REGION=garage
S3_BUCKET=pickleballs-media
S3_ACCESS_KEY_ID=<bucket-scoped key>
S3_SECRET_ACCESS_KEY=<bucket-scoped secret>
DATABASE_URL=<private Postgres URL>
DIRECT_DATABASE_URL=<same private Postgres URL>
```

Production migrations use `prisma.deploy.config.ts`, which requires
`PB_SELF_HOSTED=true` and permits only `migrate deploy`. Keep `.env` pointed at
local development. Never run `migrate dev` or `db push` against production.

## Verify a rolling deployment

The web image defines the `pickleballs-web` Traefik service, with an active
readiness probe at `/api/health?ready=1` every three seconds. Its routers take
precedence over Coolify's generated web route; static assets retain their
separate service. The dedicated WebSocket router uses this same health-checked
service without response compression. The older `pickleballs-realtime.yml`
router remains a fallback for pre-adoption images.

On SIGTERM, the web wrapper marks its private drain file, keeps serving for ten
seconds while Traefik stops selecting it, then forwards SIGTERM to Next. Existing
requests can finish within Coolify's 300-second stop grace period, and WebSockets
close promptly so clients reconnect. `/api/health` remains a public availability
check; only the `ready=1` probe returns 503 during the withdrawal period.
The compatibility lease remains held until the child actually exits. Avoid
shortening the stop grace period below the drain delay plus the AI run limit.

### Release verification

The production worker automatically enqueues a `verify-deployment` job at startup.
Set `DEPLOYMENT_DISCORD_WEBHOOK` on the worker at runtime only, using the existing
Coolify Discord destination. It waits up to 20 minutes for both public release
health stamps to match its baked commit, then requires the sign-in page and all
its referenced static assets to pass for 60 seconds. It sends one combined success
or failure result. This runs on the server through the existing Postgres job queue,
without blocking worker readiness or Coolify's serial deployment queue.
Completed jobs suppress duplicate announcements for the same commit for 90 days.
Delivery errors retry three times; an ambiguous network failure can still cause a
duplicate Discord message. A replacement worker skips older release jobs.
Coolify's deployment-failure alerts cover builds that fail before this job starts.
These checks cannot alert during a complete host or Internet outage because the
monitor runs on that same host.

Run `bun scripts/verify-production-deploy.ts --watch` before pushing to main.
It records the current built deployment ID and asset URLs, polls public health,
the sign-in page, and old assets throughout the release, then checks all captured
old and new assets again after a 60-second observation period. It exits nonzero
on any failed check or if no new release is observed within 15 minutes. Without
`--watch`, it performs a single-release smoke check.

Also verify both web and worker report the intended commit and healthy status
in Coolify. The static service does not need a rebuild for ordinary app changes:
the new web container publishes its assets to their shared directory automatically.

If Coolify reports a failed deployment, check its build log and
`/api/health?release=1` before restarting anything. A failed build does not replace
the running web container. Web and worker deploy independently, so one can have
advanced while the other remains on the previous commit. Fix the failing check
and push again, then confirm both services converge on the intended release.
Do not bypass validation or restart a healthy container to clear a failed badge.

This checks sampled HTTP availability and asset continuity, not every user action.
An old tab checks `/api/release` before automatic route refreshes and receives
the server release on WebSocket connection. A newer release pauses automatic
route refreshes until the page can upgrade safely. API-backed messages, badges,
comments continue syncing through compatible APIs. An idle page
reloads after ten seconds without interaction, preserving scroll position.
Unsaved form fields, open dialogs, active writes, uploads block
that automatic reload. Closing a task/proof editor retains its in-memory draft
and continues blocking the upgrade until it is saved or cleared. Existing
persisted chat drafts survive it.
Normal navigation may still trigger Next's version-skew reload; a before-unload
guard protects in-memory edits. Browser crashes, abrupt device shutdown and
storage denial cannot be made lossless by this guard. The web allows 300 seconds for requests to drain during shutdown. The
single worker pauses during replacement and retries unfinished durable jobs.
Migrations must preserve the running release and all data that is still wanted
(see AGENTS.md).

## Safe database evolution

`deploy/compatibility.json` starts at generation 1. `deploy/run.mjs` holds a shared
Postgres session advisory lock for the generation throughout the web/worker
process lifetime, including shutdown. A lost lock connection stops that instance.
The migration runner holds exclusive locks on retired generations before any
cleanup. If either service still uses one, deployment fails while the old web
continues serving. A database floor prevents a retired image from restarting.

Every migration after `20261020013040_remove_goals` needs `deployment.json`:

```json
{
  "kind": "expand",
  "reason": "Adds an optional column; old readers and writers still work."
}
```

An expand migration that only relaxes a CHECK constraint can declare
`relaxedChecks: [{ "table": "TableName", "constraint": "CheckName" }]`.
Review that each named constraint really is a CHECK and the replacement accepts
every previously valid row. Only the exact quoted `ALTER TABLE ... DROP CONSTRAINT ...;`
statement is exempted from the conservative SQL scan, never CASCADE or other
removals. Preserve the expanded constraints when rolling back application code;
restoring stricter checks could reject data written by the new version.

For an incompatible change, use two releases. First deploy code that tolerates
the old and new shapes, preserve/backfill wanted data, and increment the generation.
After both services are verified on that preparation release, ship the cleanup:

```json
{
  "kind": "contract",
  "requiresGeneration": 2,
  "reason": "Generation 2 no longer reads or writes the removed column."
}
```

The generation must identify the already-live preparation code, not merely the
new cleanup release. Update Prisma selections in the preparation release too;
default queries select every generated scalar field. For a removed field/model,
the preparation schema can retain it with `@ignore`/`@@ignore`, keeping the
database column while removing generated client access. New migrations are checked
in the build and at startup. Common destructive SQL mislabeled as expand is
rejected. This scan is deliberately conservative, not a substitute for reviewing
function bodies, constraints, data conversions and API compatibility. The floor
never rolls backward, even after a failed cleanup; fix forward. On first adoption,
verify both services have replaced the pre-gate images before any contract change.

HTTP endpoints and event schemas need their own compatibility review: old tabs
can outlive several rapid deployments. Keep old input/output shapes usable until
those clients can upgrade safely. Retaining static assets alone does not do this.

## Realtime ownership

One browser connection carries typed invalidations. Database events identify the
affected resources; missing hints remain a full catch-up for older releases.
One route scheduler updates server-rendered data. The feed reuses its first page
from that snapshot and fetches only already-loaded older pages. Notifications,
chat owns their API data, so unrelated route refreshes cannot
overwrite those snapshots. Focus, online, visibility and cross-tab recovery are
coordinated centrally. Healthy connections do not poll; reconnecting connections
retain the fifteen-second fallback and always fetch authoritative state on return.

Run `bun run test:browser deployment` against a fixture started with
`SOURCE_COMMIT=fixture-release-a bun run test:fixture`. This injects a release
transition into the real browser transport, checks draft and write protection,
safe reload and bounded recovery. It complements, rather than replaces, the
real rolling-deployment HTTP/asset verifier and authenticated production checks.

For the authenticated check, leave a signed-in tab open across two actual
releases. Once the first release contains the upgrade coordinator, open an editor
without submitting anything and deploy the second release. The editor must stay
open with its input intact. Clear the test input, close it and wait for an idle
upgrade. Confirm the
static script URLs carry the new `dpl` commit and the hidden
`[data-realtime-connection]` marker returns to `live`. That marker is set only
after the authenticated WebSocket receives its ready frame. Keep this production
check read-only; use disposable fixtures for messages, uploads and timer writes.

When changing shutdown behavior, the first deployment only installs the new
handler: the retiring process still runs the old code. Validate a subsequent
compatible deployment before claiming that the new drain path passed. Keep the
public verifier running through that entire handoff and its observation period,
then confirm both release stamps and the signed-in WebSocket connection.

## Migration verification

- All 28 source public tables matched destination row counts and ordered row
  hashes after restore. All 25 Prisma migrations were already applied.
- Copied all 955 R2 objects (1,578,319,132 bytes). Every destination object was
  read back and verified by SHA-256, size, and content type.
- Verified public signed multipart upload, CORS preflight, exposed ETag, signed
  download checksums, and rejection of anonymous object access. Garage needs
  separate CORS rules for apex and www, rather than both origins in one rule.
- Verified queue persistence, duplicate suppression, retries, process concurrency,
  and abandoned-job recovery with a disposable database.
- A disposable real-worker video job passed FFmpeg encoding, poster generation,
  database publication, and public signed downloads. Its data was removed.
- Verified a real GitHub push initiated a successful Coolify deployment, public
  apex/www health returned 200, and the existing signed-in browser session and
  migrated video playback worked after DNS cutover.
- All three Trigger cloud schedules are disabled. Local schedules are enabled:
  reconcile hourly (UTC), prune daily at 10:30 UTC, recover every five
  minutes (UTC). The OpenRouter credential was validated; a fresh AI generation
  and delivery of a push notification were not part of the migration smoke test.

## Operations and rollback

- Web: `pjd7ddc7afz1fjxsu9veepnx`
- Worker: `jpccsyfelscs72ncmnn98xdh`
- Static assets: `ktxfb3ereojvgf3lbtamrfym`
- Retired Compose application: `wandtzt9k9stel4hkuuymjs8` (auto-deploy disabled)
- Postgres: `e4f3e1knwyipgf90j2xhlnrz`
- Garage service: `ekp7vnegd1clc0tzy1hvjar2`
- Garage container: `garage-ekp7vnegd1clc0tzy1hvjar2`
- Tunnel: `895f9e5c-e4cc-4761-84c3-861b4cda945d`

Garage has one node with a 150 GB placement capacity, not a disk quota or a
replicated second copy. Every upload now also keeps its original and smaller
copies, so media grows faster than before; raise the capacity in Garage's
layout before it fills. The app key can read/write only the media bucket.
Server credentials and migration artifacts are under root-only
`/data/pickleballs/`. Never commit secrets or print them in logs.

Cloud-resource deletion is being handled separately. Do not rely on Vercel,
Neon, R2 or Trigger as a rollback target: the owner is retiring those services,
and they never mirrored writes made after cutover. Rolling back the web image
in Coolify only works while the older code still matches the current schema.
After a breaking migration, roll forward with a fix instead. Cloudflare DNS and
the Tunnel remain required.

Coolify maintenance uses UTC schedules, converted from Tucson time:

| Task                     | Tucson time | UTC cron     |
| ------------------------ | ----------- | ------------ |
| Automatic Coolify update | 03:00 daily | `0 10 * * *` |
| Docker cleanup check     | 04:00 daily | `0 11 * * *` |

Docker cleanup runs only above 80% disk usage. Unused-volume/network deletion
stays disabled; retained application images are preserved. Resource status-change
and restart-limit alerts are enabled in the existing Discord channel. Maintenance
times are staggered, not transactionally gated on the previous task's success.

## Backups

Backups are manual by choice: the owner images the whole server disk with
Clonezilla about once a month. That image covers Postgres, Garage (uploaded
media, including kept originals), Coolify and server configuration together.
Anything created since the last image exists only on the server's disk, so a
disk failure can lose up to a month of posts and uploads. This is an accepted
trade-off for a small private group.

There are no automatic backups, including Coolify's instance database backup,
and none should be added without the owner asking. The former Proton Drive
integration has been retired: its schedules, host scripts, client and
credentials are removed, and the files it left in Proton Drive receive no
updates. The Git repository holds application code only, not database records,
uploaded media or server configuration.

## Circle time zones

Circle calendars use stored IANA zones. Existing circles and old create requests
retain America/Phoenix; new forms explicitly send the creator's selected zone.
Changing a zone leaves date-only history, task deadlines (24 elapsed hours),
plans, and other UTC instants intact. Streak start days and retirement zones are
preserved. Active streaks, check-ins, report weeks, and future reminders use the
new calendar. A large zone change can change which day is currently open.

Generation 3 understands these calendars. Creating a non-legacy circle or
changing a circle's zone takes exclusive transaction locks for generations 1
and 2. While either old service is running, the request returns a retryable 409.
After both drain, the same transaction raises the database runtime floor to 3,
preventing an old worker from restarting against new calendars. This is an
additive migration; roll back by leaving the added columns in place. After any
new zone is enabled, fixes must use generation 3 or later, not an old image.
Existing sessions and old request shapes remain supported. Stale streak forms
are rejected when their displayed zone no longer matches the circle.

The worker checks streak reminders at minutes 2, 17, 32, and 47 UTC, evaluates
local hours per circle, and deduplicates by user, circle, local date, and slot.
This covers half-hour and quarter-hour zones and repeated DST hours. Missed-task
reconciliation uses elapsed instants; retention runs globally at 10:30 UTC.
Personal messages and support use the viewer's zone; banner editors send their
own zone along with local inputs. Date-only labels are formatted without a zone
conversion. Nonexistent input times are rejected; repeated wall times choose the
first occurrence. The calendar helpers use Temporal for day boundaries and DST.

### Files in messages

DMs and circle chats accept up to 10 attachments per message, with a 1 GiB
(1,073,741,824-byte) limit per file. Proof upload rules are separate. Supported
photos and videos retain their previews; other file types are private downloads.

Each user can start 100 message uploads per hour and reserve 50 GiB per day
(accounted in rounded-up MiB). Reservations are atomic and survive attachment
or message deletion. Reusing an upload ticket does not spend the budget again.
There are separate generous request limits for ticket creation, chunk signing,
and finalization. These limits use the shared database, not process memory.

Uploads go directly to S3-compatible storage in 8 MiB parts. The message outbox
saves upload IDs and file descriptors in session storage. After a reload, users
reselect unchanged originals; the server checks the storage manifest and skips
completed parts. File bytes are not copied into browser storage. Unclaimed new
message uploads expire after 24 hours and the deletion worker aborts multipart
uploads and removes abandoned objects. Existing conversations retain access to
claimed attachments until the message or its owning account/conversation is
deleted. General files are streamed with byte-range support and attachment
headers, with access checked on every download.

The filename migration is additive. Older open clients receive a refresh notice
for general files through both HTTP and realtime. Deploy web and worker together
as usual; during overlap an older web process can reject the new file type, and
the saved outbox can be retried after rollout. Keep the new migration applied if
rolling application code back, and redeploy this release to restore file sending.
