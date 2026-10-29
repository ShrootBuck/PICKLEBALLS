# PostHog

Production uses the US PostHog project **Pickle Balls**, ID `695530`.
The implementation collects broad product content as requested by the owner.
Passwords, credentials, cookies, authorization headers, invitation tokens,
signed URL parameters, and binary uploads are excluded or redacted.

## Configuration

Set these on both Coolify web and worker:

```dotenv
NEXT_PUBLIC_POSTHOG_KEY=<public project token>
NEXT_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
NEXT_PUBLIC_POSTHOG_ENABLED=true
```

Web needs the public variables at build time and runtime. The worker needs
them at runtime. Local `.env.local` and preview deployments use `false`.
`PB_TEST_DATABASE` disables server capture and disables the browser SDK in
fixture builds. Keep `.env` pointed at the local database.

Private source map upload is enabled using `@posthog/nextjs-config`:
`POSTHOG_PROJECT_ID=695530` and `POSTHOG_API_KEY` with the source map upload
preset on **web build only**, using Coolify BuildKit secrets. Never prefix
this key with `NEXT_PUBLIC`, commit it, or expose it at runtime. Source maps
are deleted after upload. If upload is enabled but fails, the production
build fails before replacing the running application. Without this key,
errors still arrive but minified browser stacks cannot be fully resolved.

## Collection

| Area | Signals |
| --- | --- |
| Browser | SPA pageviews/pageleaves, clicks, rage/dead clicks, heatmaps, web vitals, replay, console logs, unhandled errors/rejections, recoverable React errors |
| Identity | Stable authenticated user ID, name/email, creation time, active circle and role; reset on sign-out/account change |
| Product | Successful task/proof/review, check-in/mood, streak, bucket list, message/poll/reaction, media, screen-time, circle/member/invite, notification, support, banner and account mutations |
| Pomodoro | Timer actions and completed phases, excluding routine timer ticks |
| Server | API status, duration, request ID, authenticated actor, correlation session, route spans and unexpected exceptions |
| Worker | Background job completion/failure, duration, job type/ID and authenticated job owner when available |
| AI | `$ai_generation`, model/provider, prompt, structured response, token counts, duration, errors, trace ID and feature |

`lib/analytics/events.ts` is the event-name inventory. Mutation events fire
only after successful HTTP responses, with bounded sanitized input. Events
ending in `requested` report accepted asynchronous work; they do not claim
that processing finished. Failed requests use `api_request_failed`.
Reads and typing do not count as product conversions. Durable sends with a
client ID use a stable `$insert_id` to deduplicate retries.

Raw media bytes, network request/response bodies and headers are not recorded.
Replay records visible product text and ordinary form values. Password fields,
hidden fields, credential inputs and `[data-analytics-private]` are blocked.
Text and URL scrubbers also remove recognizable credentials. Structured
strings are bounded to 8 KB; arrays to 50 entries and recursion to 12 levels.
Replay has its own transport and masking callbacks rather than truncating
rrweb snapshots through the generic event sanitizer.

Browser requests go through `/ingest`, which routes only to fixed PostHog
hosts and strips app authorization/cookies. The browser origin is forwarded
for PostHog's recording-domain allowlist; referrer paths and queries are not.
It supports both `/array` and
`/static` asset paths. Server/worker SDKs send directly to PostHog.
Batching, bounded queues/timeouts and guarded capture keep telemetry failures
from changing application responses or job outcomes. Coolify stdout remains
available alongside PostHog Logs.
Server capture, logging and request context share process-wide state across
Next's instrumentation and route bundles. Browser IP-derived geography is
enabled, and startup logs make all three service connections verifiable.
Request spans use the native server kind, worker spans use consumer, and
PostHog's `posthogDistinctId`/`sessionId` attributes connect them to people
and recordings. Logs carry the same OpenTelemetry trace and span IDs; server
events and exceptions also carry `$trace_id`/`$span_id`.

## Flags, experiments, surveys and support

- `screen-time-ai-enabled`: server flag, true for everyone. False pauses new
  AI extraction calls. A missing flag or evaluation outage defaults to true.
- `session-replay-enabled`: browser flag, true for everyone. False stops
  replay collection. Existing product behavior is unaffected.
- `serverFeatureFlag` and `clientFeatureFlag` supply explicit fallbacks.
  Evaluate future experiment flags only when exposing the relevant feature;
  PostHog records those exposures. Do not use flags as authorization checks.
- Survey SDK and PostHog Support are enabled. No survey or experiment is
  launched. Support uses a branded Pickle Balls interface with PostHog's
  public Conversations SDK, ticket store and staff inbox. The floating Help
  button and `/help` open the same panel: a desktop window and mobile sheet.
  It includes conversation history, unread replies, per-conversation drafts,
  resolved conversations and guest email recovery. Drafts survive closing the
  panel and switching conversations, but are not persisted across a reload.
  The admin Support inbox still opens PostHog.
  The former Pickle Balls support backend, attachment handling and push jobs
  remain retired. Their database tables stay intact for rollback, and old API
  writes return 410 so an old tab retains its unsent draft. The public SDK has
  no attachment-upload method; the branded composer sends text, and safely
  renders received rich text and image links.
- The SDK's native widget is hidden through `conversations.hide()`, including
  late initialization. A host-container CSS guard prevents an initial flash.
  Remote widget settings remain enabled for older app sessions. Calls that
  select the SDK's active ticket are serialized with sending; account changes
  invalidate pending operations. A missing send acknowledgement preserves the
  draft and checks message history before offering an explicit retry, because
  the SDK does not expose a send idempotency key. Polling runs every five
  seconds with the panel open and every 30 seconds while closed, pauses when
  the page is hidden, and only marks a visible conversation read.
- `POSTHOG_SUPPORT_IDENTITY_SECRET` is a **web runtime-only** secret from
  Support settings. The server signs only the authenticated session user ID
  with HMAC-SHA256. The browser receives the per-user hash, calls `setIdentity`,
  and clears it on account changes/logout. Never put the signing secret in
  a public variable or build. This gives signed-in users cross-device tickets.
  Guests use PostHog's browser session and email identification/recovery.
- Support's public `X-Conversations-Token` header passes through `/ingest`
  only on widget API paths. App cookies and authorization headers still never
  reach PostHog. Identity hashes and widget session credentials are redacted
  from analytics properties and URLs. Widget settings and notifications are
  managed in PostHog; Pickle Balls' old support push preference is retired.

## Project workspace and self-driving

The primary dashboard is [Pickle Balls Product Health](https://us.posthog.com/project/695530/dashboard/2274861),
with ten native charts covering people, accountability, habits, conversations,
bucket lists, media, failures, background jobs, support and AI. The project
uses America/Phoenix time and restricts recordings to `https://pickle-balls.com`.
Replay sampling is 100%, with 30-day retention.

Eighteen relevant self-driving scouts run daily. Their repository scope is
`shrootbuck/pickleballs`; steering explicitly excludes other repositories,
accounts for four users and fresh data, and asks for evidence-linked reports.
Automatic PRs, comments and implementation changes are off. The existing
GitHub installation also serves another project, so its preexisting repository
access remains intact.

The `Pickle Balls workflow friction` Replay Vision monitor samples eligible
recordings at 100%, emits findings to the self-driving inbox, and is restricted
to free credits with a 2,500-credit limit. Inactive sessions can be rejected
by PostHog's eligibility rules. AI observability is also an enabled signal source.

## Verification and operations

Run `bun run lint`, `bun run typecheck --incremental false`, `bun run test`,
and relevant integration tests. The analytics tests cover secret redaction,
concurrent identity isolation, successful mutation boundaries, deduplication,
telemetry failure isolation and proxy credential/header boundaries.
For the branded support UI, start `bun run test:fixture`, then run
`bun run test:browser support` and `bun run test:browser support --webkit`.
The disposable fixture substitutes a local Conversations SDK double; it never
sends support messages or recovery emails through production PostHog. Browser
checks cover drafts, ticket routing, uncertain delivery, unread replies, guest
recovery and mobile layout, and save desktop/mobile PNGs in
`/private/tmp/pb-branded-support`.

Deploy through the normal main/Coolify flow. Verify both service commits at
`/api/health?release=1`. Visit real production pages, then inspect PostHog
Activity, People, Replay and Logs for the same session/release. Query the
`pickleballs-web`, `pickleballs-worker` and `pickleballs-browser` log services.
Source map upload, when configured, must show successful symbol sets in the
build and PostHog Error Tracking settings.

Events start at deployment, without backfilling prior activity. New event
charts stay empty until someone performs the corresponding action. Analytics
can lose queued events during abrupt termination or browser blocking; it is
not an audit ledger. Never manufacture production actions to fill charts.
Turn off capture by setting `NEXT_PUBLIC_POSTHOG_ENABLED=false` and rebuilding
web/redeploying worker. The replay flag can stop recordings independently.
