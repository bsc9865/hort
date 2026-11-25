# 0015 – Export formats and round-trip guarantee

- Status: accepted
- Date: 2026-11-25

## Context

"User owns the data" is a non-negotiable principle: full export at any time in open formats,
a versioned and backwards-compatible JSON format, and a round-trip test that must stay green.

## Decision

- **`packages/exporters`**: pure functions from one data model (`ExportV1`) to Netscape HTML,
  CSV and Markdown. The server only loads the data (`buildExport`, a handful of queries).
- **JSON** (`hort-export`, version 1, `exportV1Schema` in `packages/shared`, documented in
  `docs/export-format.md`) contains everything a user owns, including the trash and the
  cockpit; no secrets. Readers ignore unknown fields; new versions get a new number and old
  versions stay importable (`parseHortExport` is the single place that migrates).
- **Restore** goes through the normal import endpoint, which detects Hort JSON. New ids are
  assigned and references rewritten, so a backup can be restored into any account on any
  instance (also the same one).
- **Netscape HTML** folders follow the collections (default) or the cockpit
  (`structure=cockpit`), so the cockpit can go back to a browser or Bookmark Ninja.
- **CSV** follows RFC 4180 with UTF-8 BOM and defuses formula injection.
- **Images are not exported** (no extra dependency for ZIP files); they are re-fetched after a
  restore. A ZIP variant with assets can be added later without changing the JSON format.
- **Round-trip tests** (`apps/server/src/export/roundtrip.test.ts`): a data set using every
  feature goes JSON export → import into another account → export and must be identical except
  for ids (verified to fail when a field is dropped); Netscape HTML must preserve everything that
  format can carry.

## Consequences

- Every schema change must update `buildExport`, `applyHortImport` and the round-trip seed; the
  test fails otherwise.
- Exports of 10,000 bookmarks take well under a second per format (budget test: < 5 s).
