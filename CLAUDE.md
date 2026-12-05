# CLAUDE.md – Hort

This file guides Claude Code when working in this repository. Read it fully at the start of every session. The full feature catalog and phase plan live in `docs/ROADMAP.md` – read it before starting any new feature.

## 1. What Hort is

Hort is a free, open-source, self-hostable bookmark manager. The goal for the final version: the best bookmark manager available – it combines what today needs four separate tools:

1. **Cockpit** – a fast visual dashboard (new-tab page) for the links you use daily: tabs → groups → links, multi-column, colors, drag & drop.
2. **Library** – every bookmark you ever saved, with tags, nested collections, notes, smart lists and a "catalog" for rarely used links.
3. **Archive** – a permanent copy of every page (HTML snapshot, reader view, screenshot, PDF), so dead links never lose content.
4. **Finder** – one search box for keyword + full-text + semantic search, reachable via global hotkey and browser address bar.

The name: German _Hort_ = treasure and refuge; in English it echoes _hoard_.

## 2. Non-negotiable principles

These override convenience. If a task conflicts with one of them, stop and ask the maintainer.

- **Free & open source.** No paid tiers, no feature gating, no telemetry, no ads, no tracking. License: AGPL-3.0.
- **User owns the data.** Full export at any time in open formats (Netscape HTML, JSON, CSV, Markdown). Never ship a change that makes data harder to export. The JSON export format is versioned and backwards compatible.
- **Self-hosting first.** One `docker compose up` must start everything. No mandatory external services (no Redis, no Elasticsearch, no cloud APIs). SQLite is the default database.
- **AI is optional, local-first and transparent.** Off by default. Supports local models (Ollama) and any OpenAI-compatible endpoint with the user's own key. AI only ever _suggests_; changes to user data require confirmation (or an explicit opt-in rule). Can be disabled completely, which removes all AI UI.
- **Fast.** Search over 10,000 bookmarks returns in < 100 ms on modest hardware. Dashboard renders in < 1 s. Budgets are tested.
- **Keyboard-first and accessible.** Every action is reachable by keyboard; command palette (Ctrl/Cmd+K). WCAG 2.2 AA.
- **API-first.** Every feature the UI offers is available through the documented REST API (OpenAPI spec generated from code). The web app is just one API client.
- **Bilingual from day one.** UI in German and English via i18n. No hard-coded user-facing strings.
- **Privacy & security.** No third-party requests from the client without explicit setting (favicons/previews are fetched server-side and cached). Archive fetching respects robots/opt-out settings configured by the user. Passwords hashed with Argon2id, optional 2FA (TOTP), API tokens scoped and revocable.

## 3. Tech stack

TypeScript everywhere, pnpm workspaces monorepo.

| Area              | Choice                                                                                                          | Why                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Server            | Node.js 24 LTS + **Hono**                                                                                       | Small, fast, typed, runs anywhere              |
| Database          | **SQLite** (better-sqlite3) via **Drizzle ORM**; Postgres optional later                                        | Zero-ops self-hosting, one file to back up     |
| Full-text search  | SQLite **FTS5**                                                                                                 | Built in, fast                                 |
| Semantic search   | **sqlite-vec** (embeddings in the same DB)                                                                      | Hybrid search without extra services           |
| Background jobs   | Own SQLite-backed job queue (`packages/jobs`)                                                                   | Archiving, link checks, AI, imports – no Redis |
| Archiving         | **Playwright** (headless Chromium) + **SingleFile**-style single HTML + **Mozilla Readability** for reader view | Proven approach (Linkwarden/Karakeep)          |
| Web app           | **React + Vite**, TanStack Router + TanStack Query, Tailwind CSS, Radix UI primitives, dnd-kit                  | SPA served by the same Node process            |
| Validation        | **Zod** schemas shared between server, web and extension                                                        | One source of truth for types                  |
| i18n              | **i18next** (`de`, `en`)                                                                                        | Standard, supports pluralization               |
| Browser extension | **WXT** (Manifest V3; Chrome, Firefox, Edge, Safari)                                                            | One codebase for all browsers                  |
| Mobile            | **PWA** with Web Share Target (phase 2); native apps only if needed later                                       | No app store needed                            |
| Tests             | **Vitest** (unit/integration), **Playwright** (E2E)                                                             |                                                |
| Lint/format       | ESLint (typescript-eslint strict, jsx-a11y) + Prettier                                                          |                                                |
| Deployment        | Single Docker image + `docker-compose.yml`; data in one volume                                                  |                                                |

Do not add new runtime dependencies or services without asking. Prefer small, well-maintained libraries.

pnpm enforces a `minimumReleaseAge` supply-chain policy: only install versions published more than ~24 h ago (`npm view <pkg> time`) and never add `minimumReleaseAgeExclude` entries to `pnpm-workspace.yaml` (CI rejects them; see ADR 0007).

## 4. Repository layout (target)

```
hort/
├── apps/
│   ├── server/        # Hono API, job workers, serves the web build
│   ├── web/           # React SPA (cockpit, library, reader, settings)
│   └── extension/     # WXT browser extension
├── packages/
│   ├── shared/        # Zod schemas, types, constants, export format
│   ├── db/            # Drizzle schema, migrations, FTS/vector setup
│   ├── jobs/          # SQLite job queue + job definitions
│   ├── archiver/      # Page fetching, snapshot, readability, screenshot
│   ├── importers/     # Netscape HTML, Raindrop, Pocket, Pinboard, Linkwarden, Karakeep, JSON
│   ├── search/        # Hybrid search (keyword + FTS5 + vector, rank fusion)
│   ├── ai/            # Provider abstraction (Ollama, OpenAI-compatible), prompts
│   └── i18n/          # de.json, en.json + helpers
├── docs/
│   ├── ROADMAP.md     # Feature catalog & phases (source of truth for scope)
│   ├── ARCHITECTURE.md
│   └── adr/           # Architecture Decision Records (NNNN-title.md)
├── docker/
├── CLAUDE.md
└── README.md
```

## 5. Core domain model (starting point)

- **User** – id, email, password hash, locale, settings (JSON), 2FA secret.
- **Bookmark** – id, userId, url, normalizedUrl (for duplicate detection), title, description, note (Markdown), favicon, previewImage, type (link | note | image | file | pdf), status (active | catalog | trashed), readState (unread | reading | read), pinned, createdAt, updatedAt, lastOpenedAt, openCount, source (extension | import | email | api | share …).
- **Collection** – id, userId, parentId (nesting), name, icon, color, sortOrder, isSmart, smartQuery.
- **BookmarkCollection** – many-to-many (a bookmark may live in several collections).
- **Tag** – id, userId, name, parentId (hierarchical tags), color. **BookmarkTag** join table with `origin` (user | ai | rule) and `confirmed` flag.
- **Dashboard** – DashboardTab (name, color, order, columns 1–6) → DashboardGroup (name, color, column, order) → DashboardItem (bookmarkId, order). Dashboard items reference bookmarks; they are never copies.
- **Snapshot** – bookmarkId, kind (html | readable | screenshot | pdf | wayback), path/hash, size, createdAt, contentHash (to detect page changes).
- **Highlight** – bookmarkId, snapshotId, text, position selector, color, note.
- **LinkCheck** – bookmarkId, httpStatus, finalUrl, checkedAt, state (ok | redirect | broken).
- **Rule** – userId, trigger (on save | on schedule), conditions (JSON), actions (JSON), enabled.
- **Share** – collection or dashboard tab, token, permission (view | edit), password hash, expiresAt; plus members with roles for multi-user.
- **Embedding** – bookmarkId, chunk, vector (sqlite-vec).
- **ApiToken**, **Job**, **AuditLog** (for undo of bulk operations).

Schema changes always go through a Drizzle migration. Never edit applied migrations. Review generated table rebuilds: they must not select columns that do not exist yet, and rebuilding `bookmarks` drops the full-text search triggers (recreate them and refill `bookmarks_fts`; current definitions in migration 0013 plus the `file_text` trigger of migration 0032, see ADR 0016, 0034 and 0067). Rebuilding any table the change feed tracks (bookmarks, tags, collections, cockpit and the bookmark detail tables) also drops its `change_log_*` triggers: recreate them as in migration 0036 (ADR 0086; the startup check lists missing ones).

## 6. How to work in this repo

**Communication:** The maintainer speaks German. Talk to him in German. Code, comments, commit messages, docs in `docs/` and the README are in English (international project). UI strings exist in both `de` and `en`.

**Bilingual guides:** the user guide and the administrator guide exist in English and German (`docs/user-guide.md` + `docs/user-guide.de.md`, `docs/admin-guide.md` + `docs/admin-guide.de.md`). Every change to one language goes into the other in the same commit, with the UI labels exactly as in `packages/i18n` (`en.json` / `de.json`). When a feature changes what users see or do, update both guides. CI runs `node scripts/check-doc-translations.mjs`, which compares headings, tables, code blocks, keys and links of each pair.

**Workflow for every feature:**

1. Look up the feature in `docs/ROADMAP.md` (phase, acceptance criteria). If it is not there, ask before building.
2. For anything bigger than a small fix: write a short plan first (files touched, schema changes, API endpoints, tests) and wait for approval.
3. Implement in small, reviewable steps. Shared types first (`packages/shared`), then DB/migration, then API + tests, then UI + tests.
4. Run lint, typecheck and tests before declaring done.
5. Update `docs/ROADMAP.md` (tick the item), and write an ADR in `docs/adr/` for every notable decision.
6. Commit with Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`). One logical change per commit.

**Definition of done:**

- Works via API and UI; API documented in OpenAPI.
- Unit/integration tests for logic; E2E test for user-facing flows.
- Strings translated in `de` and `en`.
- Keyboard accessible; no console errors; no new lint warnings.
- Export/import still round-trips without data loss (`apps/server/src/export/roundtrip.test.ts` – keep it green; new fields must be added to `buildExport`, `applyHortImport` and the test seed).
- Performance budget tests still pass.

**Code style:**

- Strict TypeScript, no `any` without a comment explaining why.
- Validate every external input (HTTP, import files, extension messages) with Zod.
- Pure functions for domain logic; side effects at the edges.
- No silent catch blocks. Errors are typed and surfaced to the user in a helpful, translated way.
- Server never trusts the client: authorization checks on every query (scope by userId).
- Fetching remote URLs: protect against SSRF (block private IP ranges unless the admin allows them), set timeouts and size limits.

## 7. Commands

```
corepack enable && pnpm install
pnpm dev               # API on :3000 + web (Vite) on :5173 with hot reload
pnpm build             # tsc -b for all packages + web build
pnpm test              # Vitest (unit/integration/components)
pnpm test:e2e          # builds, then Playwright against a fresh server/DB (first time: pnpm exec playwright install chromium)
pnpm lint              # ESLint, --max-warnings 0
pnpm typecheck         # tsc -b (project references)
pnpm format            # Prettier (format:check in CI)
pnpm db:generate --name=<name>   # Drizzle migration from schema changes
pnpm db:migrate        # apply migrations to DATA_DIR (server also migrates on start)
pnpm generate:api      # docs/openapi.json + apps/web/src/api/schema.gen.ts – run after API changes and commit
docker compose up -d   # production-like run on http://localhost:3000
```

Notes: workspace packages resolve to `src/` via the `source` export condition in dev/tests and to `dist/` in production. Server tests use `createTestApp()` from `apps/server/src/test/harness.ts` (in-memory DB). E2E tests fail on any browser console error.

## 8. Current status

Phase 0 (foundation) is complete: monorepo, Hono API with OpenAPI, SQLite/Drizzle with migrations, auth (Argon2id, sessions, first user = admin), React shell with routing, i18n and theming, E2E + axe, Docker, CI. See `docs/ARCHITECTURE.md` and the ADRs in `docs/adr/`.

Next: phase 1 in `docs/ROADMAP.md` – plan each feature first and wait for approval.
