<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# UI SDK

Before using ui-sdk, follow the `ui-sdk` skill if installed and read
`node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also
search `node_modules/@ui-sdk/react/docs/core.md` by heading and read
`rendering.md` in the same directory.

# Copy

Never use em dashes in copy. Use commas, colons, parentheses, or separate sentences instead.

# Changelog: noteworthy features only

Treat `lib/changelog.ts` as a curated list of product updates, not a development log. Add an entry only for a substantial new capability, removal, or workflow/rule change that ordinary users would care about. Being user-visible is not enough. Ask: would someone want to learn about this because it changes what they can do or how they use the app? If the benefit is just that the app looks nicer, runs more smoothly, or works as expected, skip it. When in doubt, leave it out.

- Write a short title and plain-language description focused on the capability and why it matters. Strip incidental polish, bug fixes, and implementation details even when they shipped alongside a noteworthy feature. Do not dress up maintenance as a feature.
- Keep entries newest first, preserve original timestamps when editing history, and combine related changes into one entry. Do not add an entry for editing the changelog itself obviously.

`timestamp` is milliseconds since the Unix epoch, run `bun -e "console.log(Date.now())"` to get it.

# Dev vs prod databases

- Coolify dashboard: https://coolify.zaydkrunz.com
- Production app: https://pickle-balls.com
- Local dev uses the isolated `pickleballs` instance on database port 51218
  with shadow port 51219. Start it with `bun run db:dev`.
- `.env` must ALWAYS point at local. Production credentials live in Coolify;
  `.env.production.local` is a gitignored legacy cloud credential file.
- Production runs on the home server. Runtime and migrations use its private
  direct Postgres URL, configured as `DATABASE_URL` and `DIRECT_DATABASE_URL`.
- Schema changes: `bunx prisma migrate dev --name x` (local), commit SQL, then
  push main. Both independent Coolify web and worker containers run
  `migrate deploy --config prisma.deploy.config.ts` before startup. Never
  `db push` or `migrate dev` against production. See `docs/self-hosting.md`
  for deployment and rollback.
- Pushes to `main` deploy directly through Coolify. Both Docker targets share one
  cached validation stage: schema validation, typechecking, and isolated unit
  tests. Routine builds do not start Postgres or replay migrations. Before
  pushing schema, migration, or deployment-safety changes, run the local database
  gate (`bun run test:integration --deploy`) for populated migrations, schema/SQL
  agreement, and deployment safety. Only web compiles Next;
  it skips Next's second typecheck after the shared stage passes. Worker packages
  the checked source without compiling web. Lint runs locally with `bun run lint`.
  Use `bun run test` so module mocks stay isolated between test files.
  This is the fast suite. Run broader tests locally when the changed behavior
  warrants them: `bun run test:integration` for database workflows,
  `bun run test:migrations` for historical data conversions, and `bun run test:media`
  for encoding changes. These expensive suites do not run on routine deployments.
  Schema changes still require relevant populated-data preservation/rollback tests.
  `bun run test:fixture` starts only the browser fixture; use a relevant
  `bun run test:browser [suite]` for UI changes, not every browser suite by default.
- Keep shared Docker stages independent of per-app Coolify settings. Explicit
  optional SOURCE_COMMIT mounts suppress Coolify's per-app secret injection;
  shared commands do not consume that value. Exclude generated docker-compose
  files from source copies. Coolify's changing host mappings can invalidate RUN
  layers; a locked cache mount also stores validation receipts keyed by source
  and toolchain. Increment Dockerfile PB_CHECK_CACHE_EPOCH to force fresh checks.
  A cold/cleared build cache reruns checks. See deploy/cached-checks.mjs.
- Both containers use `deploy/migrate.mjs` before startup. It serializes migration
  attempts with a database lock and rejects modified or missing deployed SQL.
  Include migration SQL with schema changes; never edit deployed migrations.
  Verify both services report the intended commit at `/api/health?release=1`.
  A local check or push alone does not establish deployment success.
- Deployments must preserve active sessions. Keep HTTP APIs, realtime events,
  queued jobs and schema compatible across the rolling overlap and open browser
  sessions. New migrations require a reviewed `deployment.json` declaration.
  For a removal, rename or incompatible reshape, ship a preparation release
  first and increment `deploy/compatibility.json` generation. Both web and
  worker must run that generation before a separate contract migration can
  require it. The runtime gate blocks cleanup while older processes exist.
  Keep temporary compatibility code only for that transition, then remove it.
  See `docs/self-hosting.md` for examples, browser recovery, and verification.
- Never lose data that is still wanted. Before dropping or reshaping anything,
  move the data it holds (rename instead of drop and recreate, backfill, or
  convert into the new shape). Wrap destructive migrations in one
  transaction, check them against a populated database, and never let a
  change to one table delete unrelated rows. Only discard data for features
  that were deliberately removed.

Whenever making UI changes, once you're done, show me a render that I can just, like, click and I can see a PNG or something of mobile and desktop views of the relevant affected UI.

Never add those renders (or any other screenshots) to the repo or to git. Write them to a temp or scratchpad directory and send them from there.

# iOS releases

For every authorized App Store submission, default to automatic release on
approval for all users immediately. Verify both choices on the specific
version in App Store Connect before submitting, following the
[iOS release checklist](mobile/README.md#app-store-submission). EAS uploads
the build to TestFlight. Public App Review is a separate submission.
