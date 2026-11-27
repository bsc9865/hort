# 0035 – Highlights

- Status: accepted
- Date: 2026-11-27

## Context

The roadmap asks for highlights with colors and notes, listed per bookmark and globally. The
reader view (ADR 0033) renders the archived article in the app's DOM. The data model in
CLAUDE.md sketches `Highlight – bookmarkId, snapshotId, text, position selector, color, note`.

## Decision

- **Anchored to text, not to a snapshot**: snapshots are replaced when a page is archived
  again, so a `snapshotId` reference would lose highlights. A highlight stores the quoted text,
  up to 32 characters before and after (W3C TextQuoteSelector) and the character offset in the
  article's plain text (TextPositionSelector) as a hint. Re-anchoring picks the occurrence with
  the best matching context, then the nearest to the old offset; if the text is gone the
  highlight is kept and shown as "no longer in the archived text".
- **Anchoring happens in the client** on the same sanitized article HTML the reader shows
  (`lib/highlight-anchor.ts`, `lib/highlight-dom.ts`): marks are `<mark data-highlight>`
  elements wrapped around the text nodes a highlight spans. The text used for offsets is parsed
  like the rendered container (a `<template>`, not a full document parse, which would drop
  leading whitespace and shift every offset).
- **Table `highlights`** (user, bookmark, text ≤ 5000, prefix, suffix, position, color: yellow,
  green, blue, pink, purple, Markdown note, timestamps), deleted with the bookmark.
- **API**: `GET/POST /api/bookmarks/{id}/highlights`, `PATCH/DELETE /api/highlights/{id}`,
  `GET /api/highlights` (newest first, `q` in text and note, `color`, cursor paging; trash
  excluded).
- **UI**: selecting text in the reader shows a color toolbar (or `H` for yellow, which also
  works with a keyboard selection); a "Highlights (n)" panel lists them in reading order with
  note editing (Markdown), color change, "show in text" and delete – the keyboard path for
  everything. Clicking a mark opens its entry. A "Highlights" page lists all of them with search
  and a color filter. Highlight colors are translucent so text keeps its contrast in every
  reader theme.
- **Export**: highlights are user data and part of the JSON export (`highlights`, optional for
  older files) and import; importing onto already saved bookmarks skips identical highlights.

## Consequences

- Very large edits of an article (re-archived after a redesign) can orphan highlights; they stay
  listed with their text and note.
- Netscape HTML, CSV and Markdown exports do not carry highlights yet.
