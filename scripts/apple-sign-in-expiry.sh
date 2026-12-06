#!/bin/sh
# Read only the expiry timestamp, including during a rolling web deployment.
set -eu
ssh -o BatchMode=yes -o ConnectTimeout=10 zayd@pickleballs 'sh -se' <<'REMOTE'
containers=$(sudo -n docker ps --filter name=pjd7ddc7afz1fjxsu9veepnx --filter health=healthy --format '{{.ID}}')
if [ -z "$containers" ]; then
  echo 'No healthy production web container found' >&2
  exit 1
fi
for container in $containers; do
  sudo -n docker exec -i "$container" node <<'NODE'
try {
  const jwt = process.env.APPLE_CLIENT_SECRET;
  const claims = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url"));
  if (claims.sub !== process.env.APPLE_CLIENT_ID || !Number.isSafeInteger(claims.exp)) {
    throw Error();
  }
  console.log(new Date(claims.exp * 1000).toISOString());
} catch {
  console.error("Production Apple sign-in expiry is missing or invalid");
  process.exitCode = 1;
}
NODE
done
REMOTE
