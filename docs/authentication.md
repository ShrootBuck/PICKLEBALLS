# Authentication and session lifetime

Discord proves identity at sign-in. Pickle Balls then issues its own revocable,
database-backed session in an HttpOnly cookie (Secure in production, SameSite=Lax).
Discord access-token expiry does not expire this app session. Discord API token
refresh is separate; Discord authorization revocation is not currently monitored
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

`deferSessionRefresh` keeps server component, API and WebSocket session reads
from advancing the database expiry without delivering the renewed cookie. Cookie
caching remains disabled, so authorization reads still check the session store.
Origin checks, rate limits and recent-session requirements for sensitive actions
remain in place.

Existing unexpired sessions adopt the new lifetime on their next browser renewal;
expired sessions are never resurrected. Previously loaded app versions need to
load the new client once to activate this renewal lifecycle. No schema migration
or bulk extension of stored sessions is needed.
