#!/bin/sh
set -eu
# Coolify can inject build secrets into RUN. Start checks with a clean environment
# so tests cannot contact production services or use production credentials.
if [ "${PB_CLEAN_CHECKS:-}" != 1 ]; then
  exec env -i PATH="$PATH" HOME=/tmp PB_CLEAN_CHECKS=1 sh deploy/check-build.sh
fi
export DATABASE_URL=postgresql://postgres:disposable@127.0.0.1:5432/pickleballs_test
export DIRECT_DATABASE_URL="$DATABASE_URL"
export BETTER_AUTH_SECRET=disposable-build-check-secret-000000
export DISCORD_CLIENT_ID=test DISCORD_CLIENT_SECRET=test
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export NEXT_TELEMETRY_DISABLED=1
export NODE_OPTIONS=--max-old-space-size-percentage=100
bun run db:validate
bunx --no-install next typegen
# The checks RUN mounts a persistent cache here. Incremental build info only
# lets tsc skip re-checking unchanged files; changed files and their
# dependents are always checked again.
if [ -d /var/cache/pickleballs-tsc ]; then
  bun run typecheck --tsBuildInfoFile /var/cache/pickleballs-tsc/tsconfig.tsbuildinfo
else
  bun run typecheck
fi
# Database, historical migration, browser and encoding tests run locally when
# their behavior changes. Routine builds do not start a database.
bun run test
printf 'passed\n' > /app/.checks-passed
