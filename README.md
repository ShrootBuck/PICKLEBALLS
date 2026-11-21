# Pickle Balls

Pickle Balls is a Next.js web app with an Expo and React Native app for iOS. Private circles bring daily tasks, proof, peer reviews, mood check-ins, habit streaks, and weekly screen time together. Messaging and the bucket list are retired.

The root Next.js app serves the web interface and owns authenticated HTTP APIs, OAuth, PostgreSQL, uploads, realtime connections, and background jobs. The iOS app lives in `mobile` and talks to the same server through `/api/mobile`. It is not part of the web build or the Docker images.

## Stack

- Next.js 16 and React 19 for web, shadcn/ui Base Nova with Base UI primitives
- Expo SDK 58, React Native and Expo Router for iOS, with native Liquid Glass on supported versions
- Prisma ORM 7, PostgreSQL, Better Auth
- Bun worker, AI screen-time reading, Sharp and FFmpeg media processing

## Local setup

```bash
bun install
cp .env.example .env
bun run db:dev        # start isolated dev + test Prisma Postgres instances
bun run db:generate
bun run db:migrate    # apply all migrations to the local database
bun run dev           # web app and API on port 3000
bun run dev:worker    # optional: background jobs (videos and screen-time reads)
```

The worker needs `BACKGROUND_BACKEND=postgres` in `.env` and, for videos,
`ffmpeg` and `ffprobe` on `PATH`. Without it, pushes are sent inline and photos
are processed by the web server.

The `Pickle Balls` circle is created automatically on first owner sign-in.

## Dev vs prod databases

- **Local dev** uses Prisma Postgres instance `pickleballs`: database port
  `51218`, dedicated migration shadow port `51219`. `.env` points there.
- **Prod** is PostgreSQL on the home server (see `docs/self-hosting.md`). Its
  URL lives **only** in Coolify. `.env.production.local` is a gitignored legacy
  cloud credential file. Never put a prod URL in `.env`.
- **Social regression tests** start a disposable Docker Postgres container on a random loopback port. The optional UI fixture uses app port `3317` and local media port `3318`. It never resets a Prisma dev instance or accepts an existing database URL.

Prisma dev's TCP endpoint always routes to its one internal `template1`
database, regardless of the path in the URL. A different URL path is therefore
not isolation. Separate ports provide the isolation; `SHADOW_DATABASE_URL`
also prevents `migrate dev` from replaying migrations against the dev data.

Local Prisma CLI commands read database settings directly from `.env`, even if
Bun injects the production backup into the process environment. Remote database
and shadow targets are rejected. The disposable test runner passes
its own loopback target explicitly.

Rule of thumb: if `.env` ever contains `pooled.db.prisma.io`, stop and fix
it before running any `prisma` or `db:` command.

## Database migrations

Schema changes go through Prisma Migrate, never `db push`:

```bash
bunx prisma migrate dev --name describe_the_change  # local, applies + creates SQL
bun run db:migrate                                   # local: applies committed pending SQL
```

In production both Coolify containers run `deploy/migrate.mjs` before startup,
so a failed migration stops the new release while the previous one keeps
serving. See `docs/self-hosting.md`.

`bun run db:reset` destroys all current database data and re-applies
migrations. Run it only when a reset is intentional.

Treat committed migrations as immutable. If an applied migration is wrong,
add a corrective migration instead of editing the old SQL.

Backward compatibility with the release currently serving traffic is not
required. A migration may rename, drop, or reshape schema in the same deploy as
the code that needs it, and unused columns, tables, and enum values should be
deleted rather than kept for older releases. What must never happen is losing
data that is still wanted:

- Move data before removing its old home: rename instead of dropping and
  recreating, backfill new columns, and convert rows into the new shape.
- Wrap destructive migrations in a single transaction so a failure leaves the
  database untouched.
- Check the migration against a populated database (see
  `tests/challenge.migration.ts` for a PGlite example that replays every
  migration).
- Prisma does not track hand-written `CHECK` constraints. Dropping a column
  silently drops constraints that mention it, so recreate them.

One-time note: databases created with the old `db push` flow have no
migration history. Mark the baseline as applied once instead of replaying it:

```bash
bunx prisma migrate resolve --applied 20260903000000_baseline
```

If production reports P1002, do not blindly start several more deployments.
Prisma's advisory lock waits for only ten seconds, so overlapping builds can
make one fail safely. Let the active deployment finish, then retry once. If no
deployment is active, inspect lock `72707369` in `pg_locks` joined to
`pg_stat_activity`; an abandoned idle session may need to be terminated first.

## Discord authentication

Create a Discord application and configure these redirect URLs:

- Local: `http://localhost:3000/api/auth/callback/discord`
- Production: `https://YOUR_DOMAIN/api/auth/callback/discord`

Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and the first owner's immutable
Discord ID as `BOOTSTRAP_DISCORD_USER_ID`. The bootstrap identity gets the OWNER
membership. Anyone with Discord can register and create their own circle. Joining
an existing circle requires an unused `/join/[token]` link from its owner; both new
and returning users can follow that link. Returning members use `/sign-in`.

Better Auth stores seven-day sessions, database rate limits, encrypted OAuth
tokens, and Discord provider-account identity. Discord usernames and avatars refresh on sign-in; an invite-assigned display
name is preserved. Phone-only Discord accounts get a non-routable
placeholder email because the auth user table requires a unique email.

## AI behavior

The app uses AI SDK 7 `generateText` with a bounded `Output.object` schema for
weekly screen-time extraction.

Every request uses `deepseek/deepseek-v4.1-flash-1017`, disables fallbacks, requires supported parameters, times out after 60 seconds, and retries
once. AI never resolves proof. A friend does. Metadata-only run logs are stored;
prompts and images are not logged.

## Storage

Photos are decoded, auto-rotated, stripped of metadata, bounded to 4096 pixels
and re-encoded as WebP, with smaller copies for feeds and the original kept
privately. Media routes require circle membership on every request and send
private caching plus `nosniff`. See `docs/media-delivery.md`.

App history is kept indefinitely. This includes tasks, proofs,
check-ins, replies, activity, images, and AI run metadata.
The app does not run an age-based purge.

The worker's hourly reconcile job marks overdue tasks as missed; it does not
delete data.

## Checks

```bash
bun run db:validate
bun run db:generate
bun run audit:ui
bun run lint
bun run typecheck
bun run build
```

See [the September 2026 audit](docs/audit-2026-09-04.md) for changes, verification,
and remaining limitations.

### Temporary dependency overrides

`deepmerge-ts` 8.0.2 and `mysql2` 3.24.3 override vulnerable transitive versions
pinned by Prisma 7.10.0. Prisma config loading, client generation, schema validation,
disposable migrations, and the production build are checked with these versions.
The deepmerge v8 Map-merging change does not affect this plain-object Prisma config;
this app uses PostgreSQL and does not use the MySQL driver. Remove the overrides
when Prisma ships patched pins. Lodash was updated within its supported range.

## Tests

Use `bun run test`, not bare `bun test`: each file runs in its own process so
module mocks cannot leak between suites. Tests are grouped by runtime needs:

| Command                             | Coverage                                                                                                            | Requirements         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `bun run test`                      | Fast logic, validation, route contracts, mocked AI                                                                  | Bun                  |
| `bun run test:integration --deploy` | Populated migrations, SQL/schema agreement, migration locking, readiness, rolling compatibility and pending cleanup | Docker               |
| `bun run test:integration`          | Real database workflows, private chat uploads, populated migrations and SQL/schema agreement                        | Docker, FFmpeg       |
| `bun run test:migrations`           | Historical data-conversion regressions (`*.migration.ts`)                                                           | Bun, embedded PGlite |
| `bun run test:media`                | Real video encoding, rotation, frame preservation, seeking, posters and cancellation (`*.media.ts`)                 | FFmpeg and ffprobe   |

Routine deployments run schema validation, typechecking, the fast unit suite and
`test:integration --deploy`. The deployment gate runs three integration files,
without installing FFmpeg or replaying all feature, historical migration and video
tests on the production host. Both Docker targets reuse the same successful gate.

Run the broader suites locally when their behavior changes: integration for
database workflows, historical migration tests for data conversions, video tests
for encoding, and the relevant browser workflow for UI changes. Changes that drop
or reshape data still require populated-data preservation and rollback checks.
There is no requirement to run every suite for routine copy or UI edits.

The full integration command discovers all `*.integration.ts` files and runs them
sequentially against one disposable database. AI responses and object storage stay
local. Use `bun run test:integration --media-only` for only the media database workflow.

For browser work, use two terminals:

```bash
bun run test:fixture                  # migrate, seed and serve, without rerunning tests
bun run test:browser                  # default: app-layout
bun run test:browser app-layout    # select one workflow
bun run test:browser --help           # list workflows; --webkit selects Safari's engine
```

Start the fixture with `--video` for the media browser workflow. Install browser
runtimes with `bunx playwright install chromium webkit` if needed. Every browser
script uses the same fixture validation and browser launcher.

The fixture prints a login URL with four disposable profiles. Use
`http://localhost:3318/login` for the owner or append `?user=eddie` for a peer.
It disables external AI and push delivery, serves local media, and writes its
environment overrides to `/private/tmp/pb-social-test-env.json`. Stop it to remove
the database and environment file. Its separate `.next-browser` output and Webpack
polling avoid interfering with the regular dev server.

The original [social redesign check record](docs/social-redesign-2026-09-08.md)
remains available as historical verification. Current deployment instructions are
in [self-hosting](docs/self-hosting.md).

## iOS app

Run `npm --prefix mobile ci` once, then `bun run typecheck:expo` to check the native client. Web deployments do not build or typecheck it.

For simulator development, set `EXPO_PUBLIC_API_URL` to your local API origin and run `bun run expo`. Native distribution and native push setup require a later Expo project and signing configuration. Web push uses the existing server configuration.
