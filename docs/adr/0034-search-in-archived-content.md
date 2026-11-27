# 0034 – Search in archived content

- Status: accepted
- Date: 2026-11-27

## Context

The archive (ADR 0032) stores each page's text (`snapshots.text`: the article from the reader
view, else the whole page text). The roadmap asks for full-text search inside archived content.
Search uses one FTS5 index (`bookmarks_fts`, ADR 0016) kept in sync by triggers.

## Decision

- **Same index, one more column**: `bookmarks_fts` gets a `content` column (migration 0013).
  FTS5 cannot add columns, so the migration drops and recreates the table and all its
  triggers and refills it, including the text of existing archives. One index keeps ranking,
  highlighting and the query syntax uniform; a second FTS table would need merged rankings.
- **Sync**: triggers on `snapshots` (rows of kind `html`) set or clear `content`; re-archiving
  (delete + insert in one transaction) replaces it. At most 200,000 characters per page are
  indexed, so huge pages do not bloat the database. `rebuildSearchIndex` and the startup check
  include the column.
- **Ranking**: BM25 weight 0.5 for `content` (title 10, tags 6, URL 4, description 2, note 1):
  a word in the archived text alone finds the bookmark, but never outranks a match in its own
  title or tags.
- **Excerpt**: `snippet()` around the match in the archived text, returned as
  `highlights[id].content` only when that column matched; the library shows it below the
  description ("In the archived page: …").
- **Query syntax**: `archive:only` / `archive:no` (FTS5 column filters `content : (…)` and
  `{title tags url description note} : (…)`; `-archive:only` = `archive:no`) and the filter
  `is:archived`.

## Consequences

- The index grows with the archive (roughly the size of the indexed text).
- Rebuilding `bookmarks` in a future migration must recreate the triggers from migration 0013.
