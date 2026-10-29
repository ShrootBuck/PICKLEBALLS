# PostHog opportunity audit

Audited October 28, 2026, Arizona time. Project: Pickle Balls, `695530`, US region. Repository baseline: `afa4f76a155ed0a91b11b06a139defecd5205ea5`.

This audit combines current application code, the live PostHog workspace, production telemetry, the rendered support widget, and current PostHog documentation. It assesses useful additions and improvements rather than assuming the existing integration needs replacing.

## Recommendation

The foundation is already broad: product events, identity, circle context, replay, heatmaps, web vitals, support, errors, logs, traces, AI instrumentation, operational flags, and self-driving are present. Adding more SDKs indiscriminately would contribute little.

The most valuable next work is:

1. Measure successful accountability workflows and meaningful return usage, beyond submission counts.
2. Use one contextual survey and better replay segments to explain friction.
3. Add focused failure alerts and application metrics for the background worker.
4. Measure screen-time extraction quality and connect AI work to its originating request.
5. Give Support an interface that matches Pickle Balls while keeping PostHog's backend.
6. Use circle-targeted feature flags for actual rollout decisions. Keep statistical experiments for a larger audience.

The project was created at `2026-10-29T03:33:53Z`, the evening of October 28 in Arizona. Collection has only a few hours of history. Empty charts are not evidence of broken instrumentation, and this window cannot establish retention, churn, week-over-week changes, or statistically meaningful experiment results. The app currently serves a four-person audience according to its implementation documentation and scout steering.

## What is already present

| Area | Verified state | Assessment |
| --- | --- | --- |
| Product analytics | Broad successful-mutation events, sign-up/sign-in hooks, Pomodoro actions, authenticated identity and circle context | Good base. Outcome semantics and analysis are the main gaps. |
| Dashboards | Ten native charts on [Pickle Balls Product Health](https://us.posthog.com/project/695530/dashboard/2274861), plus eight separate sample insights | Useful activity inventory. Sample retention and pageview-to-autocapture funnels exist, but do not describe the accountability loop. |
| Web analytics | SPA pageviews, pageleaves, performance and geography configured | Already using it. Add meaningful conversion goals when acquiring users becomes a real workflow. |
| Replay and heatmaps | Replay enabled, 100% sampling, 30-day retention, production-domain restriction, heatmap/dead-click capture | Reasonable for current scale. Improve saved views before changing collection. |
| Replay Vision | One enabled workflow-friction monitor, comprehensive sampling, free-only, 2,500-credit cap; three observations recorded at inspection | Already used, with sensible evidence-focused steering. No need for a duplicate monitor. |
| Error tracking | Browser/server/worker exception paths; 604 valid symbol sets, zero invalid sets in the live listing | Source maps are actually uploaded, not merely configured. A complete audit of every individual stack's symbolication was outside this review. |
| Logs and tracing | Live browser, web and worker log services; request/job spans; release, person and session correlation where available | Strong foundation. Async context and diagnostic classification can improve. |
| Feature flags | `screen-time-ai-enabled` and `session-replay-enabled`, both at 100% | Intentional operational controls. A 100% rollout does not make a kill switch obsolete. |
| Surveys and experiments | SDK support enabled; no saved surveys or experiments | Surveys are useful now. Experiments are premature at this audience size. |
| Support | Native widget enabled, authenticated identity signing, native tickets and staff inbox | Backend is useful. Default widget appearance clashes with the app. |
| AI observability | Manual generation instrumentation in the code; no recent generation event activity found during this inspection | Wired, but live extraction quality/cost behavior is not yet established. |
| Self-driving | Eighteen enabled daily scouts; GitHub integration; automatic implementation off | Already substantial adoption. Reports should remain hypotheses until reproduced. |
| Definitions and alerts | No saved actions, catalog metrics, insight alerts or log alerts in inspected inventories | Add a few definitions and actionable alerts, not a governance project. |
| Data and automation | No warehouse sources, workflows, evaluation datasets, evaluations or data endpoints in inspected inventories | Selectively useful later, detailed below. |
| Application Metrics | Live page offers an open-alpha feature preview; currently off. No application metric emission found in the inspected integration | Useful for queue depth, queue age and pool pressure. Treat the alpha as supplementary monitoring. |

Implementation references: [analytics documentation](analytics.md), [client initialization](../lib/analytics/client.ts), [server capture](../lib/analytics/server.ts), [route instrumentation](../lib/analytics/route.ts), [event inventory](../lib/analytics/events.ts), [auth hooks](../lib/auth.ts), [worker](../scripts/worker.ts), [AI](../lib/ai.ts).

## 1. Turn activity counts into product answers

The dashboard accurately labels most current events as submissions. The next useful question is whether people get through the workflow and come back to use it again.

Create these analyses first:

| Question | Definition and implementation |
| --- | --- |
| Do invited users activate? | Invite landing, successful sign-in or sign-up, confirmed membership, then the first task/proof/check-in/streak action. `user_signed_up` and `user_signed_in` already exist. Add only missing landing/redemption milestones, including the OAuth invite-redemption path. |
| Do tasks reach a useful outcome? | Task creation, proof submission, review, final accepted/challenged/expired outcome. Join by the actual task/proof/post identifiers. The creator and reviewer can be different people, so a default same-person funnel would be misleading. |
| Do uploads actually become posts? | Upload requested, upload finalized, processing completed/failed, post published. Show end-to-end time separately from individual HTTP or worker duration. |
| Do people return to participate? | First meaningful accountability action followed by another meaningful action in a later day/week. Keep ordinary visits as a separate measure. Start with counts and individual journeys while the audience is tiny. |
| Which features become habits? | Weekly distinct participants and active days for tasks/proof, streaks, check-ins, screen time and Pomodoro. Use feature-specific success events rather than sidebar clicks alone. |

The existing HTTP wrapper knows the route, actor, input and response status, but does not generally extract created entity IDs or final business state. Add explicit domain events after durable state changes, with stable entity IDs and idempotency keys. Preserve the existing HTTP events as submission measures.

Suggested additions, subject to final naming conventions:

- `post_approval_resolved`: post ID/type, circle, final decision, resolution source (`member` or `automatic`), original submission time, resolution time and actor when there is one.
- `media_processing_finished` and `media_post_published`: media/post ID, circle, owner, duration and outcome, including an explicit failed or skipped result where applicable.
- `screen_time_extraction_finished`: extraction/job ID, valid/invalid result, failure category, duration and eventual published-post ID when available.
- `invite_redeemed`: non-secret invite identifier/type and circle, covering direct and OAuth redemption. Never include the invite token.

Preserve the real reviewer as the actor. Do not attribute someone else's review to the original author just to make a person funnel work. Use entity joins or an appropriate circle aggregation for collaborative outcomes. An asynchronous completion event also must not claim every accepted request produced a completed result.

Create only a few reusable actions/definitions initially: "Meaningful accountability activity", "Submitted proof", and "Final proof/post outcome". For each, record included events, actor/entity, timezone and exclusions. Add richer catalog definitions after these settle.

Acceptance: one genuine task/proof cycle can be followed from submission through its eventual result, and its events reconcile with the corresponding application records. Historical records predating collection are excluded from conversion denominators or explicitly handled as legacy cases.

## 2. Fix segmentation before interpreting the charts

The main dashboard does not filter test accounts, while several default replay playlists do. The internal/test cohort matches an explicit property or the owner's email domain. For a four-person app, excluding the owner also excludes real product usage.

Use an explicit distinction between test activity and genuine participation. Align charts and replay views on that definition. Do not globally switch on the current exclusion and silently remove a quarter of the intended audience. Local/fixture capture is already disabled; keep that behavior.

The replay workspace contains generic sample playlists that need attention:

- "All recordings" has a minimum duration of 60 seconds and test-account exclusion. It is not literally all recordings, and short failed sessions can be valuable.
- "Recordings of Gmail users" actually filters on Google acquisition source. Its name does not match its query.
- "Mobile device recordings" filters `snapshot_source=mobile`. Use verified mobile-browser device/viewport properties for this web app instead of treating this sample filter as a reliable phone-browser segment.
- The console-error sample playlist should be checked against the browser Logs configuration. Replay console recording is explicitly disabled, so a replay-console filter is not a dependable substitute for browser error events/logs.

Recommended saved views: mobile web, failed upload/extraction, abandoned proof submission, review/challenge flow, and sessions containing an unexpected error. Add heatmaps for the feed, task/proof entry points and mobile navigation. Compare actual users' journeys; rage clicks and empty states alone do not prove a defect.

The existing Replay Vision prompt already asks for demonstrated failures, timestamps and restraint around inferred intent. Keep that discipline. With three observations, it is too early to evaluate its precision quantitatively.

## 3. Use Surveys for feedback you can act on

This is the best immediately useful unused product capability. At four users, a short explanation is more useful than an NPS score with two decimal places.

Start with one optional question after a meaningful completed flow: "What was confusing or annoying about this?" Attach the feature and outcome context. Show it at most once per person in 30 days, make dismissal easy, and avoid covering an active upload, timer or message composer. A separate prompt after a repeated recoverable failure could ask what the person was trying to do, but should not stack with the first survey.

PostHog supports event-based targeting and custom survey presentation, so the prompt can use the app's visual language. Have a concrete review/triage routine for responses before launching more surveys. [Survey creation and targeting](https://posthog.com/docs/surveys/creating-surveys)

Acceptance: eligible users see one unobtrusive prompt at the intended point, dismissal/cooldown work, responses retain feature context, and no survey appears during critical input.

## 4. Finish the operational picture

### Alerts

There are no saved insight/log alerts in the inspected inventories. Self-driving's daily reports are useful analysis, but are not a substitute for an operational alert when an important job fails.

Start with a few actionable conditions:

- An exhausted media/proof/extraction job, with job/entity link and release.
- Repeated server 5xx or an unexpected exception blocking a core action, deduplicated by cause and release.
- A queue that has pending work older than an agreed processing budget.

Do not alert on a lack of user traffic in a four-person app. Separate expected authentication/validation/conflict/rate-limit responses from server failures; `api_request_failed` currently includes all unsuccessful HTTP statuses. Failed attempts and terminally failed jobs also need separate measures so retries do not look like multiple lost outcomes.

Log alerts support filtered thresholds, cooldown/noise controls and historical simulation. Simulate before activation and choose a notification destination deliberately. No alert or notification subscription was activated by this audit. [Log alerts](https://posthog.com/docs/logs/alerts)

### Application Metrics and async context

Application Metrics is a useful next product for the worker: queue depth, oldest pending job age, processing duration, retry/exhaustion counts and database pool waiting clients. Use bounded dimensions such as job type, service and outcome. Keep user IDs, raw URLs and job IDs in traces/logs instead of metric labels.

The live workspace shows open-alpha onboarding with the preview disabled. Some documentation still describes private alpha; the project's actual onboarding is the stronger availability signal. Keep existing process health checks while evaluating it. [Application Metrics](https://posthog.com/docs/metrics), [metrics architecture](https://posthog.com/docs/metrics/architecture)

Worker instrumentation currently derives actor/circle only from fields directly present in the job payload. Jobs carrying only media/proof/message identifiers can lose that attribution. The initiating browser session and request trace are not propagated through the queue. Add a small, optional, backward-compatible context envelope at enqueue time, then use trace links/parentage appropriate to asynchronous work. Old queued payloads must continue working during deployment overlap.

`background_job_completed` currently means the handler returned. It does not distinguish "published", "already done", "no work" or a legitimate skip. Add a bounded outcome and retry/attempt information where the handler can supply it. Dead-letter processing should have its own terminal-failure signal, including jobs killed before their catch block executes.

WebSocket read receipts bypass the HTTP `messages_read` mapping. Normalize that semantic event if read behavior will be analyzed, and add reconnect/terminal-operation failure diagnostics when useful. Do not turn typing or every heartbeat into product-conversion events.

### Diagnostic quality

The supplied PostgreSQL warning appeared as an error-severity log. The console mirror preserves how Node emitted it, but the message is a `DeprecationWarning`. Preserve warning type, code and stack as structured diagnostics, and route these to a deprecation view rather than counting every occurrence as a broken user request. Do not suppress the underlying condition.

## 5. Make AI observability measure extraction quality

Current instrumentation captures prompts, structured output, tokens, model, latency and errors. That is a good start. The missing question is whether the extracted screen-time values are right and usable.

Improvements in [lib/ai.ts](../lib/ai.ts):

1. Separate blocked requests from provider calls. Feature-disabled and application-rate-limit branches currently emit `$ai_generation` error events even when no model was called. A persistence failure after a successful model response can also be recorded as a generation failure.
2. Separate actual provider latency from total workflow duration, which currently also includes flag evaluation, rate limiting and the database write.
3. Reuse/link the surrounding trace ID for `$ai_trace_id` instead of an unrelated UUID. Carry browser session and job context through asynchronous extraction. `$ai_session_id` is an AI interaction grouping, not a replacement for the browser session; a single-shot extractor does not need a fictional multi-turn conversation.
4. Record prompt/schema version, retry attempts and provider usage details when available. Verify PostHog's automatic model/pricing match; provide authoritative cost metadata when the provider supplies it. Missing explicit cost fields alone do not prove costs are absent because PostHog can calculate them.
5. Track the business result separately: valid extraction, rejected image, extraction failure, successful publication, and any correction/challenge. A deliberately rejected non-Screen-Time image is not automatically an AI outage.

PostHog supports linking distributed and AI traces using the same trace ID, and automatically derives supported model costs from token usage. [Trace correlation](https://posthog.com/docs/distributed-tracing/link-ai-observability), [cost calculation](https://posthog.com/docs/ai-observability/calculating-costs)

Use Datasets, Evaluations and the Playground for a small curated regression set: completed week versus current week, daily-average versus weekly-total confusion, missing dates, unreadable values, partial app lists, and invalid screenshots. Score expected numeric fields and validity decisions, not generic sentiment. Start with deterministic checks; use an LLM judge only for a question that benefits from one. [Evaluations](https://posthog.com/docs/ai-evals)

The production event replaces image bytes with a placeholder. Therefore, a judge reading only that event cannot verify image-reading accuracy. Maintain an explicitly selected fixture dataset with known expected results rather than pretending the production trace contains the image. No production images were exported or added to a dataset in this audit.

Prompt Management is optional later. Code-versioned prompts already have review and rollback; attach a prompt version now, and use remotely managed prompts only if editing/comparing them outside deployments becomes useful. Remote retrieval must have a tested local fallback and a pinned version strategy.

Acceptance: a single test extraction has connected request/job/model context; blocked requests do not inflate provider failures; the fixture set catches a daily-average/weekly-total regression; displayed cost can be compared with provider usage for a real call.

## 6. Make Support look like the product

The native widget was opened on the production help page without sending a message. Its bright white ticket panel, black "Conversations" header and generic controls clash with the dark app. The configured primary color is `#000000`.

A brand-color change is a small improvement, but the documented widget settings do not expose a complete theme system for the panel, typography and component shapes. PostHog explicitly supports custom interfaces through `posthog.conversations`. [Widget options](https://posthog.com/docs/support/widget), [Support JavaScript API](https://posthog.com/docs/support/javascript-api)

Recommended design:

- A help button using existing app tokens, with a matching desktop panel and a mobile sheet.
- A direct "Contact support" action on `/help`, ticket history, readable messages, clear sending/retry states and unread indicators.
- Existing PostHog ticket storage, staff inbox, identity signing and session context remain the underlying service.
- A useful fallback when the SDK is unavailable. Support currently depends on overall analytics initialization, so disabling capture globally also removes the widget.

Build against documented SDK methods for availability, identity, tickets, messages and read state. Verify supported attachment/recovery behavior before promising parity. Avoid fragile CSS against widget internals or reviving a second support backend.

Acceptance includes guest and signed-in flows, account changes, cross-device history, unread state, retry without duplicate messages, keyboard behavior, mobile safe areas, and desktop/mobile screenshots. This audit did not change the UI or send any support message.

## Other PostHog products and whether to use them

| Product/capability | Recommendation for Pickle Balls |
| --- | --- |
| Feature flags and Early access | Useful for the next substantial change. Opt in a circle or a named test group, measure exposure at use, and keep shared collaborative behavior consistent. Flags must never replace authorization. Existing kill switches should remain. |
| Experiments | Defer statistical A/B testing with four users. Use flags for controlled rollout and collect qualitative evidence. An experiment becomes useful when there is a clear hypothesis, primary outcome and enough eligible traffic. |
| Web analytics goals | Add invite/auth/first-action conversion goals once the missing milestones above are reliable. Examine referral and device differences, not pageviews alone. |
| Workflows | Potentially useful for onboarding or a carefully chosen re-engagement sequence after the audience grows. The app already has worker-driven reminders and notification preferences; avoid duplicate schedules and respect those preferences. No workflow messages were enabled. [Workflows](https://posthog.com/docs/workflows) |
| Broadcasts | Low current value with four users and existing in-app banners. Add only for a real communication need with an explicit audience and preference handling. |
| Data warehouse / Postgres source | Useful later for exact current-state questions such as pending approval backlog or invites without redemption. Start with a small read-only reporting surface and selected tables, not the whole application database. New connectivity/access and billing need a deliberate setup. Event instrumentation is enough for the first improvements. |
| SQL editor, notebooks, models and endpoints | Use SQL/notebooks for the cross-person entity journey above. Introduce a model only once a useful query is repeated. No reason yet to expose a public analytics endpoint or build a large transformation layer. |
| CDP destinations and transformations | Add a destination for a specific downstream consumer, such as a selected operational alert. Do not duplicate all telemetry into another system. Existing application-side credential redaction should remain at the collection boundary. |
| Event filtering / warehouse exports / managed migrations | Operational tools when cost, migration or data-sharing requirements arise. No immediate migration or export requirement was found. |
| Engineering analytics | Potentially useful for CI duration/flaky tests later. The existing GitHub connection and scout access do not prove engineering data ingestion is configured. Deployment checks primarily run through Coolify, so GitHub-only charts would not describe the entire delivery process. |
| Revenue, marketing and customer analytics | Low priority without a corresponding billing, campaign or account-management workflow. Do not invent revenue events for an unpaid accountability app. Circle properties already provide useful segmentation. |
| AI clusters and MCP analytics | Defer clusters until there is enough AI traffic to cluster. MCP analytics applies to an actual instrumented MCP product; using PostHog's MCP tools to audit this app is not evidence that the app needs it. |
| Product tours | No tour-management surface was visible in this project's product menu, and this audit did not establish an available setup path. Revisit only if onboarding observation shows people need guidance; do not plan a rollout from SDK type names alone. |
| Annotations | Add release annotations for meaningful workflow changes, alongside the release identifiers already captured. They make later changes in behavior easier to interpret. |
| Self-driving skills and scouts | Already used extensively. Revisit findings after real activity accumulates. Evidence, sample sizes and reproduction matter more than enabling every remaining scout. Keep automatic implementation under the existing deliberate controls. |

## PostgreSQL warning: local fix completed

The attached [self-driving report](https://us.posthog.com/project/695530/inbox/reports/c227cdf2-c01d-49e4-893f-16ba3bc80c83) pointed to the realtime listener. Six matching production logs were found in the inspected window. The logs did not include the origin stack, so that diagnosis was a hypothesis.

The current listener already serializes its `LISTEN`, presence notifications and heartbeat queries. A separate source of the exact warning was reproduced under Node: Prisma fans out a streak's `entries`, `schedules` and `breaks` relation reads inside one transaction, causing overlapping `pg` queries on the transaction's single connection. This matches a query shape used by the scheduled streak-reminder path.

Implemented [lib/prisma-pg.ts](../lib/prisma-pg.ts) and connected it in [lib/prisma.ts](../lib/prisma.ts). The wrapper serializes operations within each Prisma transaction, including cleanup hooks. Independent transactions still use separate pooled connections concurrently. It retains the driver's result conversion and original error identity; no schema or dependency change is involved.

Verification:

- The unmodified query reproduced the deprecation under Node with the installed driver. The same reproduction stopped emitting it with the wrapper.
- Unit coverage checks queued reads/writes, savepoint routing, cleanup order, preserved errors and independence between transactions.
- A real Node/Postgres regression covers nested relation reads, rollback after a failed query, savepoint behavior, successful commit and distinct connections for concurrent transactions.
- `bun run lint`: passed.
- `bun run typecheck --incremental false`: passed.
- `bun run test`: all 52 unit-test files passed.
- `bun run test:integration`: all 22 integration-test files passed against disposable PostgreSQL.

Tests: [unit](../tests/prisma-pg.test.ts), [integration runner](../tests/prisma-pg.integration.ts), [Node fixture](../tests/fixtures/prisma-pg-node.ts).

This is a verified fix for a demonstrated source of the warning, not proof that every historical warning had that origin. The change is local and uncommitted. Production has not been deployed or the self-driving report resolved. After release, verify both web/worker commits and observe the next reminder cycles before declaring the production symptom gone. Recheck the adapter wrapper when upgrading Prisma, particularly transaction/savepoint lifecycle behavior.

## Suggested implementation order and boundaries

1. Ship and observe the verified database fix through the normal deployment process.
2. Add outcome/entity/context instrumentation and the first meaningful funnel/retention definitions.
3. Correct replay segments and use one contextual survey.
4. Add a small set of operational alerts and evaluate Application Metrics.
5. Add the extraction regression dataset and AI trace/usage refinements.
6. Build the branded Support interface; use a flag for the rollout if useful.

No live PostHog configuration, billing limits, notifications, database access, survey, experiment or messaging flow was changed. No real user action was manufactured to populate charts. The review preserves the owner's existing choice to capture broad product content while excluding credentials and binary uploads.

Billing limits and full organization-level usage were not independently audited. Existing Replay Vision free-only/cap settings were verified. Before activating additional usage-based products, check their current project limits and usage. PostHog billing limits can stop ingestion, so reaching a cap can create missing data rather than a harmless delay. [Billing limits](https://posthog.com/docs/billing/limits-alerts)
