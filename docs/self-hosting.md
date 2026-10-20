# Home server deployment

Production moved to the Ubuntu laptop on September 26, 2026. Coolify project
**Infrastructure**, environment **production**, applications **Pickle Balls Web**, **Pickle Balls Worker**, and **Pickle Balls Static Assets**.

| Component | Production location |
| --- | --- |
| Next.js | Coolify `web` container, standalone Node.js server |
| Background jobs | One Coolify `worker` container, pg-boss queue in local Postgres |
| Database | PostgreSQL 18.6, database `pickleballs`, persistent Docker volume |
| Media | Garage 2.1.0, private bucket `pickleballs-media`, persistent data and metadata |
| Public traffic | Cloudflare Tunnel to the laptop's Traefik proxy |
| Administration | Coolify at `http://100.118.70.14:8000` over Tailscale |

## Realtime

Every signed-in, visible browser tab opens one authenticated WebSocket at
`/api/realtime`. Chat, typing, read receipts, unread badges, shared pages,
notifications, media processing, and saved Timeblock chat updates share that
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
Successful versioned responses use `private, max-age=31536000, immutable,
no-transform`, allowing browser caching while bypassing shared CDN caches.
Images and posters already use private year-long caching. Browsers may evict
media or retain only watched ranges; downloaded copies can remain after logout.
Playback tickets, errors, and unversioned video responses remain uncached.

## Deployments

Push to GitHub `main` to deploy directly through Coolify. No GitHub Actions,
release branches, API token, or manual migration command is required.

Both Docker targets depend on one shared validation stage: generated Next types,
typechecking, isolated unit tests, historical migration tests, FFmpeg tests, and populated migration/integration tests
against disposable Postgres 18.6. The migration suite checks SQL/schema agreement.
Lint runs locally (`bun run lint`), outside deployment.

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
when Coolify misses ordinary layer caching. Dependency installs may still repeat.

Only web compiles Next.js. Docker sets `PB_BUILD_TYPECHECKED=true` after the shared
checks pass to skip Next's duplicate typecheck. Ordinary local Next builds keep
typechecking. Worker packages the checked source directly, without a web compile.
Web compilation failure does not gate an independent worker deployment; this is
not an atomic two-service release. Keep the existing forward-fix policy.

Tests run with a clean environment, test-only credentials, and isolated loopback
networking. Their temporary database never enters runtime images. The release
stamp uses a separate read-only bind of the build context so Coolify's generated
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
Next.js, and passes `/api/health` (including generated queries for tasks, users,
messages, timers, uploads, notifications and planning) before Coolify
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

`/api/health` checks the database and reports the web's baked commit.
`/api/health?release=1` also returns the worker's readiness and baked commit,
using web's server-only `WORKER_HEALTH_URL`. It returns no internal URL, secrets,
or detailed errors. Ordinary container readiness does not depend on the worker,
so one service can become ready while the other is still deploying.

### Coolify setup

- Server **Advanced > Concurrent builds**: `1`; serialize builds to avoid swapping on the 7.1 GiB laptop while allowing each build to use all CPU cores.
- Web and worker source branch: `main`, commit: `HEAD`, auto-deploy enabled.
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

### Build TV

The TV button in the app header opens a read-only spectator panel for signed-in
circle members. It shows the production web/worker queue counts and each service's
latest deployment result. Coolify remains the administration and logging interface.

Set these **runtime-only web** variables in Coolify:

- `COOLIFY_API_URL`: private Coolify API base URL, ending in `/api/v1`, reachable
  from the web container (`http://coolify:8080/api/v1` on the shared Docker
  network). Do not expose the dashboard through Cloudflare.
- `COOLIFY_READ_TOKEN`: a dedicated Root Team API token with only `read` permission.
  No `read:sensitive`, `write`, `deploy`, or `root` permission is needed.
- `COOLIFY_WEB_APP_UUID`: `pjd7ddc7afz1fjxsu9veepnx`.
- `COOLIFY_WORKER_APP_UUID`: `jpccsyfelscs72ncmnn98xdh`.

The application UUIDs above were checked in Coolify on October 15, 2026. Update
them if either application is recreated. Enable API access and allow the web
container's source address if Coolify uses an API IP allowlist.
The current read-only token expires January 13, 2027. Renew it before then and
replace `COOLIFY_READ_TOKEN` on web. Coolify also creates preview copies when a
variable is added; keep both build-time and runtime access disabled for the
preview token. The production token is runtime-only.

The server reads active deployments and the latest five deployments for each
application. It filters out preview deployments and unrelated applications,
then returns only counts, statuses, short commit IDs, and timestamps. Raw Coolify
responses, commit messages, logs, credentials, and server metadata never reach
the browser. Requests share a 10-second cache per web process, including failures.
The browser polls every five seconds with the panel open and once a minute when
closed; hidden tabs stop polling. After a failure, counts are marked as stale for
at most two minutes, then replaced with unknown values. Missing configuration
shows "Off air" rather than a fabricated empty queue.

"Finished" reflects Coolify's deployment result, not the combined release
verification below. No database migration or background task is required.

### Server Monitor

The Server button beside Build TV opens CPU, RAM, swap, disk, network, temperature,
and uptime readings for signed-in circle members. It reads aggregate Linux host
counters, with no Docker socket, elevated container privileges, additional agent,
database writes, or public metrics endpoint.

On the **Linux host**, create an empty directory on the filesystem whose storage
usage should be shown (normally the root filesystem):

```sh
sudo install -d -m 0755 /var/lib/pickleballs-monitor
```

Add these **read-only bind mounts to the web application only** in Coolify's
container configuration. Preserve its existing volumes and options:

| Host source | Container destination | Access |
| --- | --- | --- |
| `/proc` | `/host/proc` | read-only |
| `/sys` | `/host/sys` | read-only |
| `/var/lib/pickleballs-monitor` | `/host/disk` | read-only |

Set the **runtime-only web** variable `SERVER_MONITOR_HOST_PATH=/host`, then
redeploy web through the normal release workflow. The empty directory makes
filesystem capacity measurable without exposing the contents of the host disk.
Keep the full `/sys` tree together so its relative device symlinks resolve. Do not
replace these mounts with the container's own `/proc` or `/sys`: network readings
must come from the host's network namespace. The feature stays unconfigured in
local macOS development; it never silently substitutes the developer's machine.

All viewers share one sample every five seconds per web process. Sampling starts
with the web server and continues even when nobody has the monitor open. The last
five minutes (at most 61 points) are kept in memory and returned on the first
request, so opening or reopening the panel immediately shows available history.
History resets when web restarts and fills over the next five minutes. Charts
leave gaps when collection fails. A first sample or a new baseline shows
"Measuring"/"Unavailable" for rates until the next sample. Closing the panel or
hiding the tab stops browser polling, while server sampling continues.
Read failures retain explicitly stale readings for at most 20 seconds, then show
an offline state and retry. An authentication failure clears readings and stops
polling until the panel is reopened.

CPU usage excludes idle and I/O wait and does not double count guest time. RAM
uses `MemTotal - MemAvailable` so reclaimable cache is not treated as occupied RAM.
Disk capacity describes the filesystem containing the mounted empty directory;
disk throughput aggregates whole physical disks, excluding partitions and virtual
devices to avoid double counting. Network throughput aggregates physical NICs,
excluding loopback, Docker bridges, and virtual adapters. Missing optional sensors
or unsupported virtual hardware are shown as unavailable, never as zero. CPU
temperature is the hottest supported CPU sensor. Frequency is the current average
reported in `cpuinfo`, not the CPU's advertised maximum.

The API returns only the validated readings used by the panel. Process lists,
commands, hostnames, IP addresses, interface/device names, and filesystem paths
are never returned. Requests require same-origin access and circle membership,
and responses use `Cache-Control: private, no-store`.

After release, open Server Monitor as a member and confirm readings advance.
Leave it closed for at least five minutes, then reopen it and confirm the charts
already contain that interval's history.
Compare CPU/RAM/storage to a host tool; compare network to a physical NIC rather
than a Docker bridge. A build, local browser fixture, or public health response
does not verify these host mounts or live monitor data.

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
comments and stopwatch continue syncing through compatible APIs. An idle page
reloads after ten seconds without interaction, preserving scroll position.
Unsaved form fields, open dialogs, active writes, uploads and planning runs block
that automatic reload. Closing a task/proof editor retains its in-memory draft
and continues blocking the upgrade until it is saved or cleared. Existing
persisted chat and planning drafts survive it.
Normal navigation may still trigger Next's version-skew reload; a before-unload
guard protects in-memory edits. Browser crashes, abrupt device shutdown and
storage denial cannot be made lossless by this guard. The web's 300-second
shutdown allowance covers the AI's 285-second
run limit, but crashes and network failures can still interrupt streams. The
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
{"kind":"expand","reason":"Adds an optional column; old readers and writers still work."}
```

For an incompatible change, use two releases. First deploy code that tolerates
the old and new shapes, preserve/backfill wanted data, and increment the generation.
After both services are verified on that preparation release, ship the cleanup:

```json
{"kind":"contract","requiresGeneration":2,"reason":"Generation 2 no longer reads or writes the removed column."}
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
stopwatch and chat each own their API data, so unrelated route refreshes cannot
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
  reconcile hourly (Phoenix), prune daily at 03:30 (Phoenix), recover every five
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
replicated second copy. The app key can read/write only the media bucket.
Server credentials and migration artifacts are under root-only
`/data/pickleballs/`. Never commit secrets or print them in logs.

Cloud-resource deletion is being handled separately. Do not rely on Vercel,
Neon, R2 or Trigger as a rollback target: the owner is retiring those services,
and they never mirrored writes made after cutover. Rolling back the web image
in Coolify only works while the older code still matches the current schema.
After a breaking migration, roll forward with a fix instead. Cloudflare DNS and
the Tunnel remain required.

Coolify maintenance uses UTC schedules, converted from Tucson time:

| Task | Tucson time | UTC cron |
| --- | --- | --- |
| Automatic Coolify update | 03:00 daily | `0 10 * * *` |
| Docker cleanup check | 04:00 daily | `0 11 * * *` |

Docker cleanup runs only above 80% disk usage. Unused-volume/network deletion
stays disabled; retained application images are preserved. Resource status-change
and restart-limit alerts are enabled in the existing Discord channel. Maintenance
times are staggered, not transactionally gated on the previous task's success.

Automatic data backups are disabled, including Coolify's instance database backup.
The former Proton Drive backup integration has been retired. Its hourly backup
and weekly restore-test schedules, host scripts, Proton client, and credentials
have been removed. Existing files in Proton Drive are retained but receive no
new backups or updates. Application code does not include database records,
uploaded media, or server configuration.
