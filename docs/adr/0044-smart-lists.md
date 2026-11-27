# 0044 – Smart lists

- Status: accepted
- Date: 2026-11-27

## Context

Roadmap phase 3: "Smart lists (saved queries as dynamic collections)". The search language
(docs/search.md) already covers tags, sites, collections, read state, types, dates and archived
text, and the schema has carried `collections.is_smart` / `smart_query` since phase 0, including
the JSON export and import.

## Decision

- **A smart list is a collection with a saved search** (`smartQuery` on `CollectionSummary`,
  `POST /collections` with `smartQuery`). It sits in the collection tree like any other
  collection, marked with a search icon, and can live inside a normal collection. Nothing to
  migrate: the columns and the check constraint already exist.
- **Live results, nothing stored.** `GET /bookmarks?collectionId=<smart list>` runs the saved
  search on every request; the list's `bookmarkCount` is the number of matches. Trash stays out
  unless the search asks for `is:trashed`, as in the search box. A search typed on top of it
  replaces the saved one; the web app starts the filter bar from the saved search, so filters
  refine it.
- **It holds nothing of its own.** Bookmarks cannot be put into a smart list (create, edit,
  batch, bulk move/add are refused with `VALIDATION_FAILED`), and it has no sub-collections. A
  collection cannot become a smart list later or the other way round; only the search of a smart
  list can be changed. The pickers in the web app and the extension leave smart lists out, and the
  importer never reuses one as a folder.
- **Not shareable.** Neither public links (ADR 0025) nor members (ADR 0043): a saved search runs
  over the owner's whole library, so sharing it would expose more than a folder does. This can be
  revisited with a "share the current matches" mode.
- **Created from a search.** "Save as smart list" next to the search results opens the collection
  dialog with the search filled in; the dialog also edits the search later.

## Consequences

- The collection list runs one search per smart list. Searches are budgeted at < 100 ms for
  10,000 bookmarks and filter-only searches are plain indexed SQL, so a handful of smart lists is
  cheap; counts could be cached if people create many.
- `in:<smart list>` in a search matches nothing (the list has no links); nesting saved searches
  is out of scope.
- The rule engine (next roadmap item) can reuse the same query language for its conditions.
