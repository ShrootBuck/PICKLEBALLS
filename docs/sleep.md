# Apple Health sleep

## How it works

In the iPhone app, open **You → Sleep**, or **Circle → Members → Sleep**. Turn on sharing in the current circle and confirm. Repeat only for circles that should see the full log. Members who join later also see the history. Web and other devices can browse and opt out. Only the iPhone app requests read access to Sleep. Where iOS offers a history range, select **All Recorded Data and Future Data** for a complete backfill.

The configured owner gets a separate **zaydkrunz.com/sleep** switch, including on the no-circle screen. It is off by default. Confirming once enables automatic publication to the public internet. No circle, daily action, watch app or Shortcut is required. Anyone can retain data they already viewed, including public data.

On iPhone, a HealthKit observer launches at app startup. An anchored query reads additions and deletions in batches. The device saves its cursor and upload credential together in the local Keychain after receiving the matching server receipt. Background delivery, refresh tasks and foreground catch-up use the same query. Keep Background App Refresh enabled. iOS controls delivery timing and may defer work when locked, force-quit, offline or in Low Power Mode. The last sync time reflects a successful query, even if no samples were readable. Check Health permissions if nights are missing.

One iPhone supplies all enabled destinations for the account. A new connection rotates the upload grant and reimports available history. A revoked or expired login stops uploads. Reconnect from Sleep to resume. Turning off the final destination deletes the server copy, including the upload grant. Removing read permission in Health stops future reads and does not revoke existing shares.

Overlaps are resolved by preferring stages over unspecified sleep and in-bed records. Awake and in-bed time do not count as sleep. Sessions use the recorded time zone when available, with the phone zone as a fallback. They are grouped by local end date, separated by gaps of at least 90 minutes. The website waits 90 minutes after the last known interval before displaying a session. That is a heuristic. Later changes still apply, and totals can differ from Apple's own source priorities.

## Service configuration

- Apply the additive migration through the normal web and worker deployment. Previous screenshot entries neither authorize HealthKit nor appear in this log.
- Pickle Balls web needs `SLEEP_PUBLISHER_USER_ID` set to the verified, stable owner ID. Generate an independent 32-byte secret with `openssl rand -hex 32` and configure the same `SLEEP_EXPORT_TOKEN` on both web services. Keep these server-only. No production value belongs in Git, public environment variables, mobile, or a request URL.
- ShrootBuck fetches `https://pickle-balls.com/api/sleep/published` server-side with a bearer token. The endpoint only accepts a day as a selector and always checks the configured owner's consent. Each response covers up to 30 wake dates. A visible page refreshes once a minute and on return. Keep both routes out of shared caches, response logging and analytics.
- For local development run Pickle Balls on port 3000 and ShrootBuck on a different port. For the test fixture use a disposable token on both processes, set the Pickle Balls owner to `demo-you`, run `bun run test:fixture`, then `bun run test:browser sleep`. Set `SLEEP_LOCAL_FIXTURE=1` on ShrootBuck in development to use port 3317. Never use a real user's history in this fixture.

## Native release check

Build a new iOS binary with the HealthKit and HealthKit background delivery entitlements enabled for the app ID and provisioning profile. Include the data flows in the privacy disclosures and App Review notes. See [App Review](app-review.md). Verify the use of HealthKit for sleep tracking and optional sharing against [Apple's program agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/) before distribution.

Use a physical iPhone and an isolated test account. Enable one private test circle. Confirm a history import, a nap, a corrected record, a deletion, a second circle with no access and opt-out. Background the app without force-quitting it. Log a new test sample in Health, lock and unlock the phone and check from a separate browser without opening Pickle Balls. Repeat across a network outage. Verify the new record arrives once and disappears on deletion. [Apple's observer query guide](https://developer.apple.com/documentation/healthkit/executing-observer-queries) requires a device for background testing.
