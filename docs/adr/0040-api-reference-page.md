# 0040 – API reference page

- Status: accepted
- Date: 2026-11-27

## Context

The OpenAPI document (generated from the route definitions, ADR 0003) is served at
`/api/openapi.json`, but reading raw JSON is no documentation. The usual renderers (Swagger UI,
Redoc, Scalar) are large dependencies, often load fonts or scripts from CDNs, and need CSP
exceptions (`unsafe-eval`/inline styles) – against the "no third-party requests" principle and
the strict CSP.

## Decision

- **An own, small renderer in the web app** at `/api-docs` (`routes/api-docs.tsx`,
  `lib/openapi.ts`): endpoints grouped by tag with method, path, summary, description (Markdown),
  whether sign-in is needed, parameters, JSON body and response fields (nested on demand), and a
  curl example with an example body generated from the schema. Deep links per endpoint
  (`#post-tags-merge`), a filter, a table of contents, a link to the raw document.
- **Public, like the document itself**: no sign-in needed, so integrators can read it first.
- **Read-only, no "try it out"**: curl with `$HORT_TOKEN` is copyable; sending requests from the
  page would need extra CSRF/token handling for little gain.
- The helpers are unit-tested against the committed `docs/openapi.json`, so every endpoint the
  server documents is guaranteed to render.

## Consequences

- No new dependency, no CSP change; the page follows the app's themes and translations.
- Exotic OpenAPI features not used by Hort (callbacks, links, XML) are not rendered.
