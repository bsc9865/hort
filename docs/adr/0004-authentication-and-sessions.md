# 0004 – Authentication: Argon2id, server-side sessions, origin check

- Status: accepted
- Date: 2026-11-25

## Context

Hort needs email/password accounts for self-hosted, mostly single-user or family
instances. The web app runs on the same origin as the API. API tokens for scripts and the
extension follow in phase 2. External auth libraries add surface area and opinions we
would mostly not use.

## Decision

- **Own implementation**, no auth framework. Dependency: `@node-rs/argon2` (prebuilt
  binaries, no install script).
- **Passwords:** Argon2id with OWASP parameters (m=19 MiB, t=2, p=1). Minimum length 9,
  maximum 256 (no hashing of huge inputs). Login has no minimum length so policy changes
  never lock users out.
- **Sessions:** 32 random bytes as token in an `httpOnly`, `SameSite=Lax` cookie
  (`__Host-` prefix and `Secure` over HTTPS). Only the SHA-256 hash of the token is stored.
  Lifetime 30 days, sliding: once less than half remains, the expiry is extended. Expired
  sessions are deleted on access and by an hourly cleanup.
- **First user becomes admin.** The check and insert run in one synchronous SQLite
  transaction, so concurrent first registrations cannot both become admin. Afterwards
  registration is closed unless an admin opens it (`instance_settings.registrationOpen`).
- **CSRF:** state-changing requests with an `Origin` header must match the app's origin
  (from `PUBLIC_URL`, trusted `X-Forwarded-*` with `TRUST_PROXY=true`, or the request).
  Requests without `Origin` are rejected when `Sec-Fetch-Site` says cross-site; otherwise
  they come from non-browser clients and are allowed (they cannot ride on a browser cookie).
- **Brute force:** in-memory fixed-window rate limits – login 10 per 15 min per IP+email
  (reset on success), registration 10 per hour per IP. Responds `429` with `Retry-After`.
- **No account enumeration on login:** unknown emails are verified against a precomputed
  dummy hash, so both failure cases take the same time and return `INVALID_CREDENTIALS`.
  (Registration necessarily reveals `EMAIL_TAKEN`.)

## Consequences

- No extra services; rate-limit state resets on restart, which is acceptable for a
  single-process self-hosted app.
- Behind a reverse proxy, admins should set `PUBLIC_URL` (or `TRUST_PROXY=true`) to get
  secure cookies, correct client IPs and a correct origin check. To be documented in the
  README.
