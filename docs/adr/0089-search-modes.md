# 0089 – Search modes and how each hit was found

- Status: accepted
- Date: 2026-12-05
- Builds on [ADR 0034](0034-search-in-archived-content.md) and [ADR 0047](0047-optional-ai-and-semantic-search.md);
  part of the design in [ADR 0088](0088-design-system.md)

## Context

The design (docs/DESIGN.md) shows a search-mode switcher (everything, title & tags, full text,
by meaning) and, on every hit, how it was found – transparency about search being one of its
principles. The search could already restrict the text match to the archived text or to
everything else (`archive:only`, `archive:no`), and the hybrid search knew which hits came by
meaning only.

## Decision

- `GET /api/bookmarks` gets `mode`: `all` (default), `text` and `content` add the matching
  `archive:` scope to the parsed query (no new search code), `meaning` runs the semantic part
  alone with the same filters (`meaningSearch`, ranked by similarity; empty with
  `semantic: false` when semantic search is off or unreachable). Text and content modes skip the
  hybrid ranking.
- Every search answer has `matchKinds` (`text`, `content` or `meaning` per result) and `tookMs`.
  The kind comes from what the search marked: meaning-only hits are `meaning`; hits whose marks
  are only in the archived-text excerpt are `content`; everything else – marks in title or
  description, or matches in tags, address or note, which have no marks – is `text`.
- The web app shows the modes as pills above the results (the mode is part of the URL), a
  badge per hit in the design's colors (petrol, amber, violet; always with its word) and the
  time next to the count. "By meaning" appears only when semantic search is available.

## Consequences

- A hit that matches both in its title and in the archived text counts as `text`.
- No index or schema change; the extra work is classifying the highlights already computed.
