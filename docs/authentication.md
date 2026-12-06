# Authentication and session lifetime

Google or Discord proves identity at sign-in. Pickle Balls then issues its own revocable,
database-backed session in an HttpOnly cookie (Secure in production, SameSite=Lax).
Provider access-token expiry does not expire this app session. Provider API token
refresh is separate; provider authorization revocation is not currently monitored
as an app-session revocation signal.

Sessions have a rolling 365-day lifetime and renew at most once per day. There is
no absolute maximum age, so a regularly used browser can remain signed in beyond
a year. A browser with no successful renewal for a year must sign in again.
Clearing cookies, explicit sign-out, session revocation, or account deletion also
requires signing in again. Longer persistence means a forgotten signed-in device
remains authorized longer.

The root layout mounts `SessionRenewal`, which activates Better Auth's client
session lifecycle. It checks on mount, focus/visibility return, reconnection and
hourly while a session is known. Offline checks are skipped. A due GET response
triggers Better Auth's POST refresh, updating the database expiry and browser
cookie together. Transient failures do not trigger navigation or erase drafts.
The client sends an explicit empty JSON object for renewal POSTs. Better Auth
1.7 otherwise sends a bodyless request that Next exposes as a stream, causing
the auth handler to reject renewal with HTTP 415. The real HTTP browser check
(`bun run test:browser session-http`) verifies both the database expiry and the
renewed browser cookie, along with continued origin protection.

`deferSessionRefresh` keeps server component, API and WebSocket session reads
from advancing the database expiry without delivering the renewed cookie. Cookie
caching remains disabled, so authorization reads still check the session store.
Origin checks, rate limits and recent-session requirements for sensitive actions
remain in place.

Existing unexpired sessions adopt the new lifetime on their next browser renewal;
expired sessions are never resurrected. Previously loaded app versions need to
load the new client once to activate this renewal lifecycle. No schema migration
or bulk extension of stored sessions is needed.

## Google setup and connected accounts

Google is enabled only when both server-only `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are present. Configure a Google Cloud Web application OAuth
client with `https://pickle-balls.com/api/auth/callback/google` as its production
redirect URI. Local development uses `http://localhost:3000/api/auth/callback/google`.
The consent audience must be External and In production so visitors can sign in
without joining a test-user list. Only `openid`, `email`, and `profile` scopes are
requested. Keep the client secret in Coolify, never in client code or git.

Both providers support normal registration and the same reserved-invite flow.
Matching emails link automatically only when the stored account and incoming
provider have both verified that email. There are no trusted-provider bypasses.

The existing `Account.issuer` field and its uniqueness constraint are retained.
Newer Better Auth releases identify accounts by `providerId` and `accountId`,
so the server fills the existing issuer from the supported provider when it
creates an account. This preserves old records and rolling-release compatibility
without an account or session migration.

Settings and the Circles account dialog also let an authenticated user explicitly
connect another provider, including one with a different email. This requires a
session created less than ten minutes ago, verified incoming identity, and a
provider account that is not already owned by another user. OAuth state and PKCE
bind the connection to the initiating account. Accounts are never merged.
Provider logins preserve the primary email, display name, and initials. Existing
circles, ownership, messages, and sessions retain the same user ID.

An existing Discord user whose Google email differs must first sign in with
Discord and use **Connect Google** in account settings. Starting with Google on
the public sign-in page would create a separate account because those emails do
not match. The settings copy makes this path visible to returning users.

## Sign in with Apple

Enable Sign in with Apple on the primary App ID `com.pickleballs.app`.
Associate a Services ID with that App ID and register the domain
`pickle-balls.com` and return URL
`https://pickle-balls.com/api/auth/callback/apple`. Web and Expo both use the
authorization-code flow in the browser. The mobile callback returns to the
app through the existing Pickle Balls URL scheme.

In Coolify set `APPLE_CLIENT_ID` to the **Services ID** and
`APPLE_CLIENT_SECRET` to an ES256 client-secret JWT signed with the team's
Sign in with Apple key. Use the team ID as issuer, the Services ID as subject,
and `https://appleid.apple.com` as audience. Keep the .p8 key private.
Rotate the JWT before its expiration (Apple allows up to six months) and
redeploy. The buttons appear when both settings are present. Existing members
using Hide My Email should connect Apple from their existing account first.

To check the expiry actually running in production, use
`sh scripts/apple-sign-in-expiry.sh` from a machine with the deployment SSH
access. It prints only UTC expiry timestamps. During a rolling deployment,
use the earliest timestamp until both versions have converged. The scheduled
Codex check alerts at 30 and 7 days remaining and follows the new expiry after
rotation.
