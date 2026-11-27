# 0038 – Two-factor sign-in (TOTP)

- Status: accepted
- Date: 2026-11-27

## Context

The principles promise optional 2FA (TOTP). Hort is self-hosted, often reachable from the
internet; a reused password should not be enough to get into someone's library.

## Decision

- **TOTP per RFC 6238** (HMAC-SHA1, 6 digits, 30 s) – what every authenticator app supports.
  Implemented on `node:crypto` (`auth/totp.ts`, tested against the RFC vectors). One step of
  clock drift either way is accepted; the last accepted step is stored (`users.totp_last_step`)
  and updated conditionally, so a code works only once, also under parallel requests.
- **QR code with `uqr`** (small, MIT, no dependencies), rendered on the server as an SVG data
  URL; the base32 secret is shown for manual entry too.
- **Setup in two steps**: `POST /auth/2fa/setup` (needs the password) stores a new secret;
  only the first valid code (`/enable`) activates it (`users.totp_enabled_at`), returns ten
  recovery codes and signs out all other sessions.
- **Recovery codes**: ten codes of 50 bits (`xxxxx-xxxxx`, case and dashes ignored), stored as
  SHA-256 hashes in `recovery_codes`, each usable once. New codes replace all old ones.
- **Sign-in**: with 2FA on, a correct password returns **202** with a random challenge instead
  of a session. `POST /auth/login/2fa` takes the challenge and an app or recovery code. The
  challenge lives 5 minutes and dies after 5 wrong codes; challenges are kept in memory (a
  restart only means entering the password again). Rate limits apply per IP and account.
- **Turning off / new recovery codes** need the password and a current code.
- **Only with a browser session**: the 2FA endpoints refuse API tokens (`FORBIDDEN`). API tokens
  themselves keep working – they are separate, scoped, revocable credentials (ADR 0022).
- **Emergency reset**: `node dist/scripts/reset-two-factor.js <email>` in the container turns 2FA
  off for one account and ends its sessions. Whoever can run commands on the server can read
  the database anyway, so this adds no new power.
- **Not in the export**: the secret and recovery codes are credentials, not user data.

## Consequences

- The TOTP secret is stored in plain text in the database, like every other secret Hort needs to
  use (it must be readable to verify codes). Protect the data volume and its backups.
- WebAuthn/passkeys can be added later as another second factor; the challenge flow stays.
