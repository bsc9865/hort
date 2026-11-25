# 0022 – API tokens

- Status: accepted
- Date: 2026-11-25

## Context

The browser extension, scripts and later integrations (MCP server, iOS Shortcut) need to call
the API without a password and without the session cookie. A browser extension cannot use the
cookie reliably and sends its own `Origin` (`chrome-extension://…`), which the CSRF origin check
(ADR 0004) rejects. CLAUDE.md requires tokens to be scoped and revocable.

## Decision

- **Format** `hort_` + 32 random bytes (base64url). The prefix makes tokens recognizable for
  users and secret scanners. The value is shown **once**; the database stores only its SHA-256
  hash (like session ids) plus a short display prefix (`hort_AbCdEf…`).
- **Table `api_tokens`**: name, scope, created, last used (written at most once a minute),
  optional expiry. Revoking deletes the row: the token stops working immediately.
- **Scopes**: `read` (GET/HEAD only) and `write` (everything else). **Account and token
  management** (`/auth/*` except `GET /auth/me`, `/tokens`) always needs a real sign-in,
  whatever the scope: a leaked token can never mint new tokens or lock the owner out.
- **Transport**: `Authorization: Bearer <token>`. Such requests skip the origin check — they
  carry no ambient credentials, so there is nothing to forge — and ignore cookies. An invalid
  token is a 401; there is no fallback to the cookie.
- **OpenAPI**: a `bearer` security scheme next to `session`; token-capable routes list both.
- Tokens are credentials, not user data: they are **not exported** and not imported.

## Consequences

- Every existing route works with tokens without changes (authorization stays `requireUser`
  scoped by user id).
- Finer scopes (per resource) can be added later by extending `TOKEN_SCOPES` and
  `tokenAllows`; existing tokens keep their meaning.
- The REST API roadmap item still needs an OpenAPI docs page in the UI.
