# Hort – Roadmap & Feature Catalog

Source of truth for scope. Each item has a priority:

- **P1 – Table stakes:** every serious bookmark manager has it.
- **P2 – Expected:** premium standard of the market leaders (Raindrop, Linkwarden, Karakeep).
- **P3 – Differentiator:** few or no tools offer it – this is where Hort becomes the best.
- **P4 – Niche / later.**

Tick items (`[x]`) when they meet the Definition of Done in `CLAUDE.md`.

---

## Phase 0 – Foundation

- [x] Monorepo scaffold (pnpm workspaces, strict TS, lint/format, Vitest, Playwright)
- [x] Hono server with health endpoint, serves web build
- [x] React web shell with routing, theming (light/dark/system), i18n de/en
- [x] SQLite + Drizzle + first migrations
- [x] Auth: registration, login, sessions, Argon2id; first user becomes admin
- [x] Docker image + docker-compose, single data volume
- [x] GitHub Actions CI (lint, typecheck, unit, E2E)
- [x] LICENSE (AGPL-3.0), README, CONTRIBUTING, CODE_OF_CONDUCT, issue templates
- [x] OpenAPI generation from route definitions

## Phase 1 – Bookmark Ninja parity (maintainer can switch)

Goal: everything needed to replace Bookmark Ninja in daily use.

**Capture**

- [x] P1 Add bookmark via web UI (URL → auto title, description, favicon, preview image, fetched server-side)
- [x] P1 Browser extension (WXT): save current page with title, tags, note, target (dashboard group / collection / catalog)
- [x] P1 Bookmarklet (fallback for any browser)
- [x] P2 "Already saved" detection in extension and UI (normalized URL)
- [x] P2 Save all open tabs / current window at once

**Cockpit (dashboard)**

- [x] P1 Dashboard tabs → groups → links; 1–6 columns per tab
- [x] P1 Drag & drop for links, groups, tabs (dnd-kit), keyboard alternative
- [x] P1 Colors for tabs, groups, links; alphabetical sort option
- [x] P2 Dashboard as browser new-tab page (via extension)
- [x] P2 Dynamic tab bar for many tabs; quick filter on the dashboard

**Library**

- [x] P1 List and card views; filter by tag, collection, domain, date, type, read state
- [x] P1 Tags with autocomplete; notes in Markdown
- [x] P1 Collections (nested, many-to-many)
- [x] P1 Catalog: archive area for rarely used links (one click to move in/out of dashboard)
- [x] P2 Bulk actions: tag add/remove/replace, move, delete, catalog – with undo (AuditLog)
- [x] P1 Trash with restore, auto-empty after configurable days

**Search**

- [x] P1 Instant search over title, URL, tags, notes, description (FTS5)
- [x] P1 Search operators: `tag:`, `site:`, `in:`, `is:unread`, `before:`, `after:`, `-exclude`, `"phrase"`
- [x] P2 Command palette (Ctrl/Cmd+K) for search and all actions

**Maintenance**

- [x] P2 Duplicate finder with merge (keeps tags, notes, collections)
- [x] P2 Dead link checker (scheduled job), status badge, list of broken links

**Data**

- [x] P1 Import Netscape HTML (browser, Bookmark Ninja, most tools)
- [x] P1 Export Netscape HTML, JSON (versioned, complete), CSV, Markdown
- [x] P1 Round-trip test: export → import → identical data

**Platform**

- [x] P1 Responsive mobile web UI; installable PWA
- [x] P1 Dark mode

## Phase 2 – Market-leader level

**Archive & reading**

- [x] P2 Automatic snapshot on save: single-file HTML, readable view (Readability), screenshot, optional PDF
- [x] P2 Reader view with typography settings, progress, read state
- [x] P2 Highlights with colors and notes; highlight list per bookmark and global
- [x] P2 Full-text search inside archived content
- [x] P3 Optional Wayback Machine snapshot on save (per-collection setting) – opt-in lookup of copies for dead links (ADR 0061); opt-in sending of new bookmarks to archive.org per person (ADR 0097)
- [x] P3 Dead link → automatically offer archived copy; redirect detection updates URL (with confirmation)
- [x] P3 Content-change detection (snapshot hash diff) with notification

**Capture everywhere**

- [x] P2 PWA Web Share Target (Android/desktop); iOS Shortcut – share target done; iOS Shortcut documented (docs/ios-shortcut.md), to be verified on a real device
- [x] P2 Save notes, images, PDFs, files (uploads with size limits)
- [x] P3 Save-by-email (IMAP inbox polling or inbound address, self-host config)
- [x] P2 Importers: Raindrop, Pocket, Pinboard, Instapaper, Linkwarden, Karakeep, Omnivore exports

**Organisation**

- [x] P3 Smart lists (saved queries as dynamic collections)
- [x] P3 Rule engine: on save / on schedule; conditions (domain, URL pattern, title keywords, source, type); actions (tag, move, add to dashboard group, archive, mark read)
- [x] P2 Hierarchical tags; tag manager (rename, merge, color)

**Sharing & teams**

- [x] P1 Public read-only link for a collection or dashboard tab, optional password and expiry
- [x] P2 Multi-user instance; shared collections with roles (viewer, editor, admin)
- [x] P4 RSS feed per collection / smart list
- [x] P4 Subscribe to RSS/Atom feeds – new entries become bookmarks (ADR 0094)
- [x] P4 E-books (EPUB) of an article or a collection for e-readers (ADR 0096); OPDS catalog for e-reader apps (ADR 0103)
- [x] P4 Archive pages behind a login from the browser extension (ADR 0095)
- [x] P4 Move collections by drag and drop and with Alt + arrow keys (ADR 0098; asked for by the maintainer)
- [x] P4 Drag bookmarks from the list onto a collection, with the selection and Undo (ADR 0100; asked for by the maintainer)
- [x] P4 Bulk read state and placing in the cockpit, with Undo (ADR 0101; asked for by the maintainer)
- [x] P4 Connect the browser extension with one click instead of pasting a token (ADR 0102; asked for by the maintainer)
- [x] P4 Safari extension on the Mac, carried by the desktop app (ADR 0099)
- [x] P4 Help in the app: built-in guides, ? buttons with a side panel and a quick tour for new accounts (ADR 0104; asked for by the maintainer)
- [x] P4 Sorting listings (also by use) and remembering layout and order per collection in the account, with "apply to all" (ADR 0106, issue #6)

**Platform & integration**

- [x] P2 REST API with scoped API tokens; OpenAPI docs page
- [x] P2 Webhooks (bookmark created/updated/deleted)
- [x] P2 Automatic backups (scheduled JSON export + DB file to local path / WebDAV / S3-compatible)
- [x] P2 2FA (TOTP)

## Phase 3 – Differentiators (the "ultimate" tool)

**Finder**

- [x] P3 Semantic search with local embeddings (in SQLite, ADR 0047); hybrid ranking (keyword + FTS5 + vector, reciprocal rank fusion)
- [x] P3 "Find similar" – use any bookmark as query
- [x] P3 Search inside PDFs and images (OCR, e.g. Tesseract, optional) – text of uploaded PDFs (ADR 0067); OCR for scans and images left out
- [x] P3 Browser address-bar keyword (omnibox) and global hotkey quick-find in the extension

**Optional AI (off by default, local-first)**

- [x] P3 Provider settings: Ollama, OpenAI-compatible endpoint, user's own key; per-feature toggles; full kill switch
- [x] P3 Tag suggestions (confirm/reject, learns from confirmations)
- [x] P3 Summaries of archived pages
- [x] P3 Chat with your library ("what did I save about …"), answers cite bookmarks
- [x] P3 Cleanup assistant: proposes merges, tag consolidation, collection restructuring as a reviewable diff – rule-based (ADR 0056) and AI sorting of unsorted bookmarks into collections (ADR 0064)

**Rediscovery – no more bookmark graveyard**

- [x] P3 Usage tracking per link (open count, last opened) – local only
- [x] P3 Auto-suggestions: frequently used → dashboard; unused for N months → catalog (always as suggestion)
- [x] P3 Reminders / resurface date per bookmark; weekly digest (in-app, optional email) – in-app (ADR 0051) and as an e-mail digest (ADR 0065)
- [x] P3 "On this day" and random rediscovery widget
- [x] P4 Spaced-repetition review for highlights

**Interoperability**

- [x] P3 Two-way sync with native browser bookmarks (selected folders, via extension)
- [x] P3 Social saves import: X/Twitter, Reddit, YouTube "Watch later", Hacker News favorites (via exports/APIs where possible)
- [x] P3 MCP server so AI assistants can search and add bookmarks (token-scoped)
- [x] P3 Obsidian/Markdown export per bookmark with highlights
- [x] P4 Floccus-compatible endpoint (so Floccus users can sync to Hort)

**Sessions & tabs**

- [x] P4 Save/restore tab sessions; session as collection

## Phase 4 – Polish & reach

- [ ] P4 Native mobile apps (only if PWA proves insufficient) – assessed in ADR 0075; iPhone app (ADR 0087) with share extension, offline changes and browser sign-in, distributed through TestFlight
- [x] P4 Desktop app wrapper with global hotkey – Tauri app for Windows, macOS, Linux with quick-find hotkey, tray, read cache and browser sign-in (ADR 0083); macOS signed and notarized (ADR 0084), Windows/Linux unsigned for now; signed auto-update after asking the user (ADR 0085); offline changes with a change feed, client ids and idempotent requests (ADR 0086). Later maybe: a full local copy with offline search
- [x] P4 Several servers in the desktop and iPhone app – add, switch (header, command palette, tray, sign-in page), rename and remove servers; each keeps its own session, cache and waiting changes (ADR 0092, issue #1)
- [x] P4 Ideas from Raindrop.io (added 2026-12-08 at the maintainer's request): collection symbols, merging and sorting collections, a moodboard layout and a layout per collection, search inside EPUBs, one search for collections/tags/highlights, personal backups to WebDAV (ADR 0091 follow-ups, ADR 0093); YouTube transcripts left out (ADR 0067)
- [ ] P4 Postgres support for large multi-user instances – assessed in ADR 0074: not until SQLite limits are reported
- [x] P4 More UI languages via community translation platform (e.g. Weblate) – setup and guide (docs/translating.md, ADR 0073); registering the Weblate project is up to the maintainer
- [x] P4 Themes and custom CSS
- [x] P4 Visual search (by dominant color) for image bookmarks
- [x] P4 Annotations directly on live web pages (extension overlay)

**Company use** (added 2026-12-01 at the maintainer's request)

- [x] P4 Single sign-on with OpenID Connect (Entra ID, Keycloak, Authentik …); accounts only from invites or existing addresses; "SSO only" with admin password fallback (ADR 0080)
- [x] P4 Outgoing HTTP(S) proxy for page fetching, archiving and link checks – HTTPS_PROXY / HTTP_PROXY / NO_PROXY (ADR 0081)
- [x] P4 Administrator switch to turn off public share links – also RSS feeds (ADR 0082)

---

## Performance budgets (tested in CI)

- Search, 10,000 bookmarks: p95 < 100 ms (server time)
- Dashboard first render with 500 links: < 1 s on a mid-range laptop
- Save from extension → confirmation shown: < 500 ms (archiving runs in background)
- Import 10,000 bookmarks (Netscape HTML): < 30 s, archiving queued afterwards

## Competitive reference (why these features)

| Need                 | Best today                                  | Hort's answer                                       |
| -------------------- | ------------------------------------------- | --------------------------------------------------- |
| Visual dashboard     | Bookmark Ninja, start.me                    | Cockpit as new-tab page, linked to library          |
| Polished all-rounder | Raindrop.io (AI & full text behind paywall) | Everything free, self-hostable                      |
| Archiving            | Linkwarden                                  | Same depth + dead-link fallback + change detection  |
| AI tagging           | Karakeep, mymind                            | Optional, local, confirmable, fully switch-off-able |
| Semantic search      | Fabric, Raindrop Stella                     | Hybrid search, local embeddings                     |
| Quick find           | Anybox (Apple only)                         | Omnibox + hotkey in every browser                   |
| Rules / smart lists  | Karakeep, Anybox                            | Both, plus usage-based suggestions                  |
| Data ownership       | linkding, Floccus                           | Full export, API, MCP, browser sync                 |
