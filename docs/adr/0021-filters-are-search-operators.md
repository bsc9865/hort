# 0021 – Library filters are search operators; list and card layouts

- Status: accepted
- Date: 2026-11-25

## Context

Phase 1 asks for list and card views and filters by tag, collection, domain, date, type and
read state. The search (ADR 0016) already has operators for almost all of them.

## Decision

- **Filters edit the search query.** Each control in the filter bar sets or removes its operator
  (`tag:`, `site:`, `type:`, `is:unread|reading|read`, `is:pinned`, `after:`, `before:`) and
  leaves everything else in the query exactly as typed (`setOperatorValues` in `@hort/search`,
  using the search tokenizer). One code path, one URL format, filters are visible in the search
  field and teach the syntax.
- **Context is kept**: filtering inside a collection, the catalog or the trash starts from
  `in:"path"`, `is:catalog` or `is:trashed`. Clearing all filters returns to the plain view.
- New operator **`type:`** (link, note, image, file, pdf).
- The "Saved until" date is inclusive in the UI and written as the exclusive `before:` of the
  next day. Refining filters replaces the history entry instead of adding one per change.
- **Layout** (list or cards) is a per-browser preference in `localStorage` (safe fallback when
  storage is blocked); cards show the preview image on top and wrap their actions.

## Consequences

- Filtering switches the library into search results (ranked when text is present, newest
  first otherwise).
- Collection filtering in the filter bar is the tree plus `in:`; a separate collection control
  would duplicate the tree.
