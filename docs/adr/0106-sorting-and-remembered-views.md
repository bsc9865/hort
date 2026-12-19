# 0106 – Sorting listings and remembering views per collection

- Status: accepted
- Date: 2026-12-19

## Context

Issue #6 asked for two things: sorting the bookmarks of a collection – also by how often they are
used, most used first – and carrying the view of one collection over to all others ("apply to
all"). Lists were always newest first, and each collection's layout lived only in one browser
(ADR 0091), so every device started over.

## Decision

- **Six orders** for plain listings (library, catalog, trash, collections): newest or oldest
  saved, title A–Z (untitled ones by their address), website A–Z (the normalized address without
  its scheme: host, then path), most opened and last opened (the open counter of ADR 0049, which
  also counts opens from the cockpit; never opened goes last). `GET /bookmarks?sort=…`; searches
  keep their relevance order and smart lists their own. Without the open counter the two
  "opened" orders are offered disabled.
- **Keyset paging for every order.** Each order ends with the id; the cursor carries the sort
  value and the id, read from SQLite itself (so text keys compare exactly as SQLite does). The
  newest-first cursor stays the plain id, so older clients keep paging. Sorted listings stay far
  inside the budget (p95 about 9 ms over 10,000 bookmarks, tested).
- **Views in the account.** The general view (`libraryView`) and each collection's own
  (`collectionViews`, by collection id) are user settings: the same on every device and app, and
  per person in shared collections. Unset parts follow the general view. What a browser
  remembered before is taken over once and then forgotten there.
- **Apply to all** (inside a collection) makes its layout and order the general view and clears
  every collection's own – after asking, since it replaces many choices at once.

## Consequences

- Settings export and import carry the views like every other setting; views of collections
  that no longer exist are harmless and ignored.
- A new order needs only an entry in the order table and its label.
