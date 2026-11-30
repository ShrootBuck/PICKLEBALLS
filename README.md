# Pickle Balls

Pickle Balls is a private accountability app for groups of friends. Members set daily commitments, post photos or videos as proof, and review each other's progress. Each circle also has a shared feed, chat, a bucket list, and weekly screen-time check-ins.

**[Try the demo circle](https://pickle-balls.com/demo)** to see how peer review works without an account. Create a task as Alex, attach a sample photo, then switch to Riley to review it.

## Explore the code

The Next.js web app and Expo iPhone app share a PostgreSQL database through the server API. A separate Bun worker handles jobs that can outlive a request, including video encoding and reading screen-time screenshots.

| Follow a feature              | Where to start                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How a friend’s review counts  | [Task rules](lib/task-policy.ts) define the approval threshold. [Proof reconciliation](lib/proof-approvals.ts) handles pending reviews when someone leaves a circle.            |
| How a video reaches the feed  | The [media delivery guide](docs/media-delivery.md) describes upload, processing, and playback. The [encoder](lib/video-encoding.ts) uses FFmpeg to prepare videos for delivery. |
| How messages stay in sync     | The [realtime protocol](lib/realtime-protocol.ts) and [connection recovery logic](lib/realtime-recovery.ts) support live updates across the app.                                |
| How the iPhone client fits in | The [native client](mobile/src) calls the [mobile API](app/api/mobile). The [iOS guide](mobile/README.md) covers simulator builds and distribution.                             |

## Run locally

For a first look with sample accounts, install Bun and start Docker, then run the following from the repository root. The fixture creates a disposable PostgreSQL database, seeds a circle, and prints a local sign-in link. It serves media locally and disables external AI and push delivery.

```sh
cp .env.example .env
bun install
bun run test:fixture
```

For development with persistent data and real sign-in, configure a session secret and an OAuth provider in the local environment file. The [example configuration](.env.example) lists the settings, and the [authentication guide](docs/authentication.md) covers provider setup. Keep the local database and shadow database on their configured ports, 51218 and 51219.

```sh
bun run db:dev
bun run db:migrate
bun run dev
```

Open [localhost:3000](http://localhost:3000). For video processing and screen-time extraction, set `BACKGROUND_BACKEND=postgres` and start `bun run dev:worker` in a second terminal. Media uploads need S3-compatible storage, video processing needs FFmpeg and ffprobe, and screen-time extraction needs an OpenRouter key.

## Verify changes

| Command                                | What it checks                                                              |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `bun run lint` and `bun run typecheck` | Formatting, lint rules, and TypeScript for the web app and server           |
| `bun run test`                         | Fast tests, each file in its own process to isolate module mocks            |
| `bun run test:integration`             | Database workflows against disposable PostgreSQL (Docker and FFmpeg)        |
| `bun run test:migrations`              | Historical data conversions against embedded PostgreSQL                     |
| `bun run test:media`                   | Encoding, playback metadata, and cancellation with FFmpeg                   |
| `bun run test:browser app-layout`      | Browser checks against the running fixture. Use `--help` to list workflows. |

Routine web and worker builds share schema validation, typechecking, and unit tests. Before pushing schema, migration, or deployment-safety changes, run `bun run test:integration --deploy` locally to check populated migrations and rolling compatibility. The [self-hosting guide](docs/self-hosting.md) covers production setup, deployment, and rollback.
