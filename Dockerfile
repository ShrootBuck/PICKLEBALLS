# syntax=docker/dockerfile:1
FROM oven/bun:1.4.0 AS bun

# Coolify passes the current container IPs to every build as --add-host entries.
# They change whenever a container is replaced, which invalidates every RUN layer
# even for identical inputs. Persistent cache mounts survive that invalidation:
# apt packages, Bun's package cache and Next's compiler cache stay warm, so a
# re-run step relinks and recompiles incrementally instead of starting cold.
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
# Explicit optional SHA mounts keep Coolify from injecting per-app secret lists
# into shared steps. These steps do not consume the SHA or any app secrets.
RUN --mount=type=secret,id=SOURCE_COMMIT --mount=type=cache,id=pickleballs-apt-cache,target=/var/cache/apt,sharing=locked --mount=type=cache,id=pickleballs-apt-lists,target=/var/lib/apt/lists,sharing=locked rm -f /etc/apt/apt.conf.d/docker-clean && echo 'Binary::apt::APT::Keep-Downloaded-Packages "true";' > /etc/apt/apt.conf.d/keep-cache && apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl curl

FROM runtime AS dependencies
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./
ENV BUN_INSTALL_CACHE_DIR=/var/cache/bun
RUN --mount=type=secret,id=SOURCE_COMMIT --mount=type=cache,id=pickleballs-bun-cache,target=/var/cache/bun,sharing=locked bun install --frozen-lockfile --ignore-scripts
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN --mount=type=secret,id=SOURCE_COMMIT --mount=type=cache,id=pickleballs-prisma-cache,target=/root/.cache/prisma,sharing=locked node node_modules/prisma/build/index.js generate

FROM dependencies AS source
COPY --exclude=docker-compose.yaml --exclude=docker-compose.yml --chown=node:node . .

# Routine builds only need types and unit tests. Database suites run locally
# when database behavior changes, rather than replaying history on every push.
FROM source AS checks
# Checks must not contact production services.
# Coolify's changing --add-host entries can invalidate even identical RUN layers.
# The locked cache stores only successful checks for exact source/toolchain hashes.
ARG PB_CHECK_CACHE_EPOCH=1
RUN --mount=type=secret,id=SOURCE_COMMIT --mount=type=cache,id=pickleballs-checks-v1,target=/var/cache/pickleballs-checks,sharing=locked --mount=type=cache,id=pickleballs-tsc,target=/var/cache/pickleballs-tsc,sharing=locked --network=none ln -s /usr/local/bin/bun /usr/local/bin/bunx && node deploy/cached-checks.mjs

# Coolify's generated Compose file changes per release/app. Bind the context only
# here to invalidate the commit stamp even for docs-only commits. Do not copy
# that generated configuration into shared checks or runtime images.
FROM source AS release
ARG SOURCE_COMMIT
RUN --mount=type=bind,source=.,target=/release-context --mount=type=secret,id=SOURCE_COMMIT node scripts/write-release-commit.mjs

FROM release AS build
COPY --from=checks /app/.checks-passed /app/.checks-passed
ARG S3_PUBLIC_ENDPOINT=https://s3.pickle-balls.com
ARG NEXT_PUBLIC_APP_URL=https://pickle-balls.com
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ENV PB_SELF_HOSTED=true NEXT_TELEMETRY_DISABLED=1 PB_BUILD_TYPECHECKED=true
# Build-only placeholders, never copied into runtime environment configuration.
# Turbopack keeps its incremental build cache in .next/cache. This RUN keeps
# Coolify's per-app secret injection (no secret mount here): it needs the
# persistent Server Actions key.
RUN --mount=type=cache,id=pickleballs-next-cache,target=/app/.next/cache,sharing=locked NODE_OPTIONS=--max-old-space-size-percentage=100 DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build DISCORD_CLIENT_ID=build DISCORD_CLIENT_SECRET=build BETTER_AUTH_SECRET=build-only-not-a-runtime-secret-000000 node node_modules/next/dist/bin/next build

# Web runs Next's traced standalone server. Its startup also runs the Prisma
# migration CLI and the pg deployment lease, so carry just those packages rather
# than the full 1 GB development dependency tree.
FROM dependencies AS runtime-modules
COPY deploy/collect-runtime-modules.mjs ./deploy/
RUN --mount=type=secret,id=SOURCE_COMMIT node deploy/collect-runtime-modules.mjs /app /runtime prisma pg libheif-js

FROM runtime AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
# A separate named service lets the first rollout coexist with Coolify's older
# generated service without conflicting load-balancer definitions. Future web
# containers share these labels and are removed from routing before shutdown.
LABEL traefik.http.services.pickleballs-web.loadbalancer.server.port="3000" \
      traefik.http.services.pickleballs-web.loadbalancer.healthcheck.path="/api/health?ready=1" \
      traefik.http.services.pickleballs-web.loadbalancer.healthcheck.interval="3s" \
      traefik.http.services.pickleballs-web.loadbalancer.healthcheck.timeout="2s" \
      traefik.http.routers.pickleballs-web.entrypoints="http" \
      traefik.http.routers.pickleballs-web.rule="Host(`pickle-balls.com`) && !PathPrefix(`/_next/static`)" \
      traefik.http.routers.pickleballs-web.priority="100" \
      traefik.http.routers.pickleballs-web.middlewares="gzip@docker" \
      traefik.http.routers.pickleballs-web.service="pickleballs-web" \
      traefik.http.routers.pickleballs-web-realtime.entrypoints="http" \
      traefik.http.routers.pickleballs-web-realtime.rule="Host(`pickle-balls.com`) && Path(`/api/realtime`)" \
      traefik.http.routers.pickleballs-web-realtime.priority="250" \
      traefik.http.routers.pickleballs-web-realtime.service="pickleballs-web"
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=runtime-modules /runtime/node_modules ./node_modules
COPY --chown=node:node lib/heic-decoder.mjs ./lib/heic-decoder.mjs
COPY --from=build --chown=node:node /app/.release-commit ./
COPY --from=build --chown=node:node /app/.next/static ./release-static
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --chown=node:node prisma.deploy.config.ts ./
COPY --chown=node:node deploy/start-web.sh ./start-web.sh
COPY --chown=node:node deploy/migrate.mjs ./deploy/migrate.mjs
COPY --chown=node:node deploy/run.mjs deploy/compatibility.mjs deploy/compatibility.json ./deploy/
COPY --chown=node:node deploy/healthcheck.mjs ./deploy/healthcheck.mjs
RUN mkdir -p /app/.next/static && chown node:node /app/.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["curl", "--fail", "--silent", "--show-error", "--max-time", "4", "--output", "/dev/null", "http://127.0.0.1:3000/api/health"]
CMD ["sh", "start-web.sh"]

FROM release AS migrate
ENV NODE_ENV=production PB_SELF_HOSTED=true
USER node
CMD ["node", "deploy/migrate.mjs"]

FROM dependencies AS worker-dependencies
RUN --mount=type=secret,id=SOURCE_COMMIT --mount=type=cache,id=pickleballs-apt-cache,target=/var/cache/apt,sharing=locked --mount=type=cache,id=pickleballs-apt-lists,target=/var/lib/apt/lists,sharing=locked apt-get update && apt-get install -y --no-install-recommends ffmpeg

FROM worker-dependencies AS worker
# Reuse the successful shared checks; the worker never compiles Next.js.
COPY --from=checks /app/.checks-passed /app/.checks-passed
# Dependencies and generated Prisma client are already inherited. Copying /app
# from source would duplicate the entire node_modules tree just to change owner.
COPY --exclude=docker-compose.yaml --exclude=docker-compose.yml --chown=node:node . .
COPY --from=release --chown=node:node /app/.release-commit ./
ENV NODE_ENV=production PB_SELF_HOSTED=true BACKGROUND_BACKEND=postgres
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["curl", "--fail", "--silent", "--show-error", "--max-time", "4", "--output", "/dev/null", "http://127.0.0.1:3001/"]
CMD ["sh", "-c", "node deploy/migrate.mjs && exec node deploy/run.mjs --conditions=react-server --import tsx scripts/worker.ts"]

# Shared immutable assets avoid chunk 404s while old and new web containers overlap.
FROM nginx:1.28-alpine AS assets
COPY deploy/assets.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -q -O /dev/null http://127.0.0.1:8080/health || exit 1
