# 0005 – Web app foundation: typed API client, strict CSP, self-contained assets

- Status: accepted
- Date: 2026-11-25

## Context

The web app must be "just one API client" (API-first), must not contact third parties
(privacy), and is served by the same Node process as the API.

## Decision

- **Typed API client from the OpenAPI spec.** `pnpm generate:api` exports the spec from
  the server code (no running server needed) to `docs/openapi.json` and generates
  `apps/web/src/api/schema.gen.ts` with `openapi-typescript`; requests go through
  `openapi-fetch`. The web app can only call what the API documents. Both files are
  committed so API changes show up in review; CI will verify they are up to date.
- **Errors are codes, not text.** API errors are mapped to `ApiRequestError(code)` and shown
  via `t('errors.<code>')`; network failures use the client-only `NETWORK` code.
- **Client-side validation reuses the shared Zod schemas**, with translated messages; forms
  use `noValidate` so browser-native (untranslated) bubbles never appear.
- **Strict Content-Security-Policy** (`default-src 'self'`, no inline scripts, no third-party
  origins) via `hono/secure-headers`. The pre-paint theme script is therefore an external
  file (`public/theme-init.js`). System font stack; no web fonts from CDNs.
- **Serving:** the server mounts `apps/web/dist` (configurable via `WEB_DIR`). Hashed assets
  get `immutable` caching, HTML gets `no-cache`, unknown non-API GETs fall back to
  `index.html`, unknown API routes keep their JSON 404.
- **Theme and UI language** are stored per browser (`localStorage`). The account locale is
  set at registration and applied at login; editing it in settings follows with the
  account settings API in phase 1.

## Consequences

- Adding an endpoint requires regenerating the client types (`pnpm generate:api`).
- Any future third-party resource (e.g. favicons) must be proxied through the server, as
  required by the privacy principle.
