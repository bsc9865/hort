# 0016 – Full-text search with SQLite FTS5

- Status: accepted
- Date: 2026-11-25

## Context

Phase 1 needs instant search over title, URL, tags, notes and description with operators
(`tag:`, `site:`, `in:`, `is:`, `before:`, `after:`, exclusions, phrases). Budget: p95 < 100 ms
over 10,000 bookmarks. No external search service (self-hosting principle).

## Decision

- **FTS5 table `bookmarks_fts`** (title, tags, url, description, note; `unicode61` with
  diacritics removed; prefix index 2/3/4) with `rowid = bookmarks.rowid`, kept in sync by
  triggers on bookmarks, bookmark_tags and tag renames (hand-written migration 0006).
  `ensureSearchIndex()` checks the triggers and rebuilds a drifted index on startup.
- **`packages/search`**: a lenient parser (never throws; unknown input becomes text) and an FTS5
  query builder that only ever emits quoted strings – user input cannot inject FTS syntax.
  Words match as prefixes, phrases exactly; exclusions use `NOT` (or a `NOT IN` subquery when
  there is no positive term).
- **Operators are SQL conditions** with bound parameters. `tag:` and `in:` are resolved to ids in
  JavaScript first (Unicode-aware case folding; SQLite's `lower()` is ASCII-only). `site:` uses
  `normalized_url`, which is always `https://host/…` – no extra column needed.
- **Ranking** with `bm25()` weights 10/6/4/2/1 (title, tags, url, description, note).
  Highlights via `highlight()` with control-character markers that the UI renders as `<mark>`
  text nodes (never HTML).
- **API**: `GET /api/bookmarks?q=…` – one listing endpoint for library, search and later the
  extension; ranked results use an offset cursor and report `total`.
- **UI**: global search field in the header (`/` focuses it), results in the library, query in
  the URL. The route announcer never moves focus out of a field the user is typing in.

## Consequences

- Measured p95 13 ms over 10,000 bookmarks (budget test in CI).
- **Any migration that rebuilds the bookmarks table drops the triggers and changes rowids**; it
  must recreate the triggers and refill the index (statements in migration 0006). The startup
  check rebuilds the index and logs an error if triggers are missing.
- No stemming; `ß` ≠ `ss`. Semantic search (phase 3) complements this.
