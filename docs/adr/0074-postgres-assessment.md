# 0074 – Assessment: Postgres support

- Status: proposed (not implemented)
- Date: 2026-11-29

## Context

Roadmap phase 4: Postgres for large multi-user instances. SQLite is the default (principle
"self-hosting first" in CLAUDE.md) and covers the performance budgets (10,000 bookmarks: search
< 100 ms).

## Findings

How closely the code is bound to SQLite today:

- **Synchronous database access**: about 650 `.run()/.get()/.all()` calls in 67 files and 57
  synchronous `db.transaction()` blocks (better-sqlite3). Postgres drivers are asynchronous, so
  every one of these call sites – and their callers – would become `async`. This is the bulk of
  the work.
- **SQL dialect**: about 90 places with raw SQL (`sql\`…\``), e.g. `coalesce`, `json_extract`,
`NOT EXISTS` subqueries, millisecond timestamps as integers – mostly portable, some not.
- **Full-text search**: FTS5 virtual table with triggers (`packages/db/src/search-index.ts`,
  migrations 0013/0032) and FTS5 query syntax in `apps/server/src/search/execute.ts`. Postgres
  would need `tsvector` columns with GIN indexes and its own ranking – a second search
  implementation to keep in step.
- **Vectors**: sqlite-vec; the Postgres counterpart is the `pgvector` extension.
- **Migrations**: 35 Drizzle migrations written for SQLite; Postgres needs its own migration
  set, and every future schema change would be made twice.
- **Job queue** (`packages/jobs`) relies on SQLite's single-writer semantics; on Postgres it
  would need `SELECT … FOR UPDATE SKIP LOCKED`.

## Recommendation

Not now. The effort is large (an estimated several weeks, touching most of the server), it
doubles the cost of every schema and search change, and nobody has hit SQLite's limits yet.
SQLite with WAL handles many concurrent readers and one writer well; instances with dozens of
active users stay well within that.

Revisit when a real instance reports limits. Then, in this order:

1. Make the data access layer asynchronous behind the existing Drizzle API (works with SQLite
   too, so it can land step by step).
2. Put the search behind an interface (`keyword`, `fulltext`, `vector`) with an FTS5 and a
   Postgres implementation, both run by the same search tests.
3. Separate migration folders per dialect; CI runs the full test suite against both.

Until then, `docs/backup.md` and the single-file database remain the simplest operations story.
