# Architecture

This document describes how Hort is built today (end of phase 0). Decisions and their
reasons are recorded in [`docs/adr/`](adr/).

## Overview

```
Browser ──HTTP──▶ Node.js process (Hono)
                   ├── /api/*        REST API (OpenAPI 3.1, Zod-validated)
                   │     └── SQLite (better-sqlite3 + Drizzle) in DATA_DIR/hort.db
                   └── /*            built web app (React SPA) from WEB_DIR
```

One process serves API and web app – no separate services, no Redis, no external APIs.
The web app is just one API client; everything it does goes through the documented API.

## Repository layout

| Path                 | Package           | Purpose                                                                                                                                                                                                                                |
| -------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/server`        | `@hort/server`    | Hono app: routes, auth, middleware, static serving, startup                                                                                                                                                                            |
| `apps/web`           | `@hort/web`       | React SPA (Vite, TanStack Router + Query, Tailwind CSS)                                                                                                                                                                                |
| `apps/extension`     | `@hort/extension` | Browser extension, WXT, Manifest V3 ([ADR 0023](adr/0023-browser-extension-and-bookmarklet.md))                                                                                                                                        |
| `apps/desktop`       | `@hort/desktop`   | Desktop app, Tauri v2 (Rust): bundles the web app, proxies `/api` with the session, signed updates; also the iPhone app ([ADR 0083](adr/0083-desktop-app.md), [0085](adr/0085-desktop-auto-update.md), [0087](adr/0087-iphone-app.md)) |
| `packages/shared`    | `@hort/shared`    | Zod schemas, types and constants shared by server and clients                                                                                                                                                                          |
| `packages/i18n`      | `@hort/i18n`      | `en`/`de` message catalogs, locale resolution                                                                                                                                                                                          |
| `packages/db`        | `@hort/db`        | Drizzle schema, migrations (`drizzle/`), connection, UUIDv7                                                                                                                                                                            |
| `packages/importers` | `@hort/importers` | Bookmark file parsers (Netscape HTML, Hort JSON; [ADR 0012](adr/0012-bookmark-import.md))                                                                                                                                              |
| `packages/exporters` | `@hort/exporters` | Netscape HTML, CSV and Markdown from the export model ([ADR 0015](adr/0015-export.md))                                                                                                                                                 |
| `packages/search`    | `@hort/search`    | Search query parser and FTS5 query builder ([ADR 0016](adr/0016-search.md))                                                                                                                                                            |
| `packages/ai`        | `@hort/ai`        | Model server clients (Ollama, OpenAI-compatible), vectors, rank fusion ([ADR 0047](adr/0047-optional-ai-and-semantic-search.md))                                                                                                       |
| `packages/jobs`      | `@hort/jobs`      | Durable SQLite job queue and worker ([ADR 0008](adr/0008-sqlite-job-queue.md))                                                                                                                                                         |
| `e2e`                | –                 | Playwright end-to-end tests                                                                                                                                                                                                            |
| `docs`               | –                 | Roadmap, ADRs, generated `openapi.json`                                                                                                                                                                                                |

Packages are TypeScript project references (`tsc -b`). During development and tests, the
`source` export condition resolves workspace packages to their `src/*.ts`; production uses
the compiled `dist/`.

Dependency direction: `web → shared, i18n` · `extension → shared, i18n` · `server → shared, i18n, db, jobs, importers, exporters, search` · `importers → shared` · `exporters → shared` · `web → search` (highlights) · `jobs → db` · `db → shared` ·
`i18n → shared`. `shared` depends only on Zod.

## Server

- **App factory** (`createApp`) receives its dependencies (`config`, `db`, `logger`), which
  keeps tests fast: each test gets a fresh in-memory SQLite database.
- **Configuration** comes from environment variables, validated with Zod at startup
  (`config.ts`); invalid values abort with a readable message.
- **Routes** are defined with `@hono/zod-openapi`: the same Zod schemas validate requests,
  type handlers and generate the OpenAPI document (`/api/openapi.json`).
- **Errors** are typed (`AppError(code)`) and always rendered as
  `{ error: { code, message, issues? } }`. Clients translate the `code`; unexpected errors are
  logged and returned as `INTERNAL` without details.
- **Middleware order:** dependencies → security headers (strict CSP) → `/api`: origin check
  (CSRF) → session resolution → route.
- **Startup:** open database (WAL, foreign keys), run pending migrations, delete expired
  sessions (and hourly), listen; `SIGTERM`/`SIGINT` shut down gracefully.

## Authentication

See [ADR 0004](adr/0004-authentication-and-sessions.md). In short: Argon2id password hashes,
random session tokens in an `httpOnly` cookie (only the SHA-256 hash is stored), 30-day
sliding sessions, first user becomes admin, origin check against CSRF, in-memory rate limits.
Public read-only share links use their own unauthenticated routes under `/api/public/`
([ADR 0025](adr/0025-public-share-links.md)).
The desktop app keeps a normal session in Rust and signs in through the browser with a one-time
code (`/connect-app`, `POST /api/auth/app-grants`, [ADR 0083](adr/0083-desktop-app.md)).
Clients that keep their own copy read the change feed `GET /api/sync/changes`, written by SQLite
triggers into `change_log`, and repeat requests safely with `Idempotency-Key`
([ADR 0086](adr/0086-sync.md)).
Scripts and the extension use API tokens (`Authorization: Bearer`, scopes `read`/`write`,
hashed, revocable; [ADR 0022](adr/0022-api-tokens.md), [docs/api.md](api.md)).

| Endpoint                  | Purpose                                         |
| ------------------------- | ----------------------------------------------- |
| `GET /api/health`         | Liveness and version                            |
| `GET /api/auth/status`    | Setup required? Registration open?              |
| `POST /api/auth/register` | Create account (first one is admin) and sign in |
| `POST /api/auth/login`    | Sign in                                         |
| `POST /api/auth/logout`   | Sign out                                        |
| `GET /api/auth/session`   | Current user or `null` (always 200)             |
| `GET /api/auth/me`        | Current user (401 when signed out)              |

## Bookmarks and background work

- `POST /api/bookmarks` saves without network access and enqueues a `fetch-metadata` job in the
  same transaction. The worker (in the server process) fetches the page via `safeFetch`
  (SSRF-protected, [ADR 0009](adr/0009-fetching-remote-pages.md)), fills empty title/description
  and stores favicon and preview image in the content-addressed asset store
  ([ADR 0010](adr/0010-asset-store.md)), served at `/api/assets/{id}`.
- `POST /api/link-preview` uses the same `MetadataService`; its short-lived cache means the
  preview shown in the dialog and the job after saving share one fetch.
- Duplicate detection compares `normalizeUrl()` (in `@hort/shared`, usable by all clients).

| Endpoint                                                                                                                                                     | Purpose                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/link-preview`                                                                                                                                     | Metadata of a URL + already-saved check                                                                                                                                  |
| `POST /api/bookmarks`                                                                                                                                        | Save (metadata follows in the background)                                                                                                                                |
| `GET /api/bookmarks`                                                                                                                                         | List (newest first; `view=library` or `view=catalog`) or search with `q` (ranked, highlights; [syntax](search.md))                                                       |
| `GET/PATCH/DELETE /api/bookmarks/{id}`                                                                                                                       | Read, update, move to trash                                                                                                                                              |
| `POST /api/bookmarks/{id}/check`, `/api/link-checks/{run,summary}`                                                                                           | Dead link checker ([ADR 0029](adr/0029-dead-link-checker.md))                                                                                                            |
| `GET /api/bookmarks/duplicates`, `POST /api/bookmarks/merge`                                                                                                 | Duplicate finder and merge ([ADR 0028](adr/0028-duplicate-finder-and-merge.md))                                                                                          |
| `GET/POST /api/bookmarks/{id}/highlights`, `PATCH/DELETE /api/highlights/{id}`, `GET /api/highlights`                                                        | Highlights ([ADR 0035](adr/0035-highlights.md))                                                                                                                          |
| `GET/POST /api/tags`, `PATCH/DELETE /api/tags/{id}`, `POST /api/tags/merge`, `POST /api/tags/operations/{id}/undo`                                           | Tags and tag manager ([ADR 0036](adr/0036-tag-manager.md))                                                                                                               |
| `POST /api/auth/login/2fa`, `GET /api/auth/2fa`, `POST /api/auth/2fa/{setup,enable,disable,recovery-codes}`                                                  | Two-factor sign-in with TOTP and recovery codes ([ADR 0038](adr/0038-two-factor-sign-in.md))                                                                             |
| `GET/PUT /api/admin/backup`, `POST /api/admin/backup/run`, `GET /api/admin/backup/files/{name}`                                                              | Automatic backups, administrators only ([ADR 0039](adr/0039-automatic-backups.md))                                                                                       |
| `GET/POST /api/webhooks`, `PATCH/DELETE /api/webhooks/{id}`, `POST /api/webhooks/{id}/{secret,test}`, `GET /api/webhooks/{id}/deliveries`                    | Outgoing webhooks with signed deliveries ([ADR 0041](adr/0041-webhooks.md))                                                                                              |
| `/api/admin/users`, `/api/admin/invites`, `/api/admin/registration`, `/api/auth/invites/{token}`, `/api/auth/reset/{token}`, `POST /api/auth/reset-password` | User administration, invite and reset links ([ADR 0042](adr/0042-user-administration-and-invites.md))                                                                    |
| `/api/collections/{id}/members`, `/api/shared`, `/api/shared/{id}/bookmarks`, `/api/shared/{id}/membership`                                                  | Shared collections with roles ([ADR 0043](adr/0043-shared-collections.md))                                                                                               |
| `/api/rules`, `/api/rules/{id}`, `/api/rules/{id}/run`                                                                                                       | Automation rules ([ADR 0045](adr/0045-rule-engine.md))                                                                                                                   |
| `GET /api/ai/status`, `/api/admin/ai`, `/api/admin/ai/test`, `GET /api/bookmarks?similarTo=`                                                                 | Optional AI: status, provider settings, semantic search ([ADR 0047](adr/0047-optional-ai-and-semantic-search.md))                                                        |
| `GET /api/bookmarks/{id}/reader`, `PUT /api/bookmarks/{id}/progress`                                                                                         | Reader view and reading position ([ADR 0033](adr/0033-reader-view.md))                                                                                                   |
| `POST /api/bookmarks/{id}/archive`, `…/snapshots`, `/api/snapshots/{id}/content`, `/api/archive/{run,summary}`                                               | Page archive ([ADR 0032](adr/0032-page-archive.md))                                                                                                                      |
| `POST /api/bookmarks/batch`, `POST /api/bookmarks/lookup`                                                                                                    | Save many / look up many URLs ([ADR 0031](adr/0031-save-all-tabs-and-new-tab-page.md))                                                                                   |
| `POST /api/bookmarks/bulk`, `…/bulk/{id}/undo`                                                                                                               | Bulk actions with undo ([ADR 0027](adr/0027-bulk-actions-and-undo.md))                                                                                                   |
| `GET /api/dashboard`                                                                                                                                         | Whole cockpit (tabs → groups → links) in one request                                                                                                                     |
| `POST/PATCH/DELETE /api/dashboard/{tabs,groups,items}`                                                                                                       | Edit the cockpit ([ADR 0013](adr/0013-cockpit.md))                                                                                                                       |
| `PUT /api/dashboard/tabs/order`, `…/tabs/{id}/layout`, `…/groups/{id}/items`                                                                                 | Reorder and move ([ADR 0014](adr/0014-cockpit-drag-and-drop.md))                                                                                                         |
| `POST /api/dashboard/from-collections`                                                                                                                       | Build cockpit tabs from collections                                                                                                                                      |
| `GET /api/collections`                                                                                                                                       | Collections (flat, with parent ids and counts) and smart lists ([ADR 0044](adr/0044-smart-lists.md))                                                                     |
| `POST /api/imports`                                                                                                                                          | Import an export file of browsers and other services, or restore a Hort JSON export (multipart, format by content, [ADR 0037](adr/0037-importers-for-other-services.md)) |
| `GET /api/export?format=json\|html\|csv\|markdown\|obsidian`                                                                                                 | Download all data ([format](export-format.md))                                                                                                                           |
| `GET /api/assets/{id}`                                                                                                                                       | Cached favicon / preview image                                                                                                                                           |

## Data model

Defined in `packages/db/src/schema.ts` (see [ADR 0003](adr/0003-uuidv7-ids-and-millisecond-timestamps.md)):
`users`, `sessions`, `instance_settings`, `bookmarks`, `tags`, `bookmark_tags`, `collections`,
`bookmark_collections`, `assets`, `jobs`, `dashboard_tabs`, `dashboard_groups`, `dashboard_items`, `api_tokens`, `shares`, `audit_log` (undo of bulk actions), `link_checks`, `archives`, `snapshots`, `reading_progress`, `highlights`. IDs are UUIDv7, timestamps integer milliseconds (UTC), enum columns
have CHECK constraints derived from `@hort/shared`, and all user data cascades on user
deletion. Schema changes always go through a generated migration.

## Web app

- **Routing:** file-based TanStack Router (`src/routes`, generated `routeTree.gen.ts`).
  `_app.tsx` guards signed-in pages; `login`/`register` redirect signed-in users away.
- **Data:** TanStack Query; the session is the `['auth', 'me']` query (from `/auth/session`).
- **API client:** `openapi-fetch` typed by `schema.gen.ts`, generated from the OpenAPI spec
  (`pnpm generate:api`). Errors become `ApiRequestError(code)` → `t('errors.<code>')`.
- **i18n:** i18next with the catalogs from `@hort/i18n`; language from local storage, else
  the browser languages.
- **Theme:** light/dark/system via a `dark` class on `<html>`, applied before first paint by
  `public/theme-init.js` (external file because of the strict CSP).
- **Mobile & PWA:** bottom navigation and full-screen dialogs below `md`; manifest and an own
  service worker (`src/sw/sw.ts`, built by `service-worker-plugin.ts`) that caches the app
  shell only, never API data ([ADR 0024](adr/0024-mobile-and-pwa.md)).
- **Accessibility:** skip link, labelled forms with linked error messages, focus reset and
  live announcement on client-side navigation (`RouteAnnouncer`), axe checks in E2E tests.

## Testing

| Level            | Tool                                       | Where                                      |
| ---------------- | ------------------------------------------ | ------------------------------------------ |
| Unit/integration | Vitest (`app.request()`, in-memory SQLite) | `**/src/**/*.test.ts`                      |
| Components       | Vitest + Testing Library (jsdom)           | `apps/{web,extension}/src/**/*.test.tsx`   |
| End-to-end       | Playwright + axe-core                      | `e2e/` (fresh server and database per run) |

CI (GitHub Actions) runs all of them plus a Docker build with a hardened smoke test
([ADR 0007](adr/0007-ci-and-supply-chain.md)).

## Deployment

A multi-stage Docker image (`node:24-trixie-slim` with headless Chromium for the archive, non-root, read-only root filesystem in
compose) with a single `/data` volume ([ADR 0006](adr/0006-docker-image.md)).
