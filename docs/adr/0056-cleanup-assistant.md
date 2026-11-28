# 0056 – Cleanup assistant (rule-based)

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap: a cleanup assistant that proposes merges, tag consolidation and collection
restructuring as a reviewable diff. It sits in the AI section, but most of it needs no model.

## Decision

- **Rule-based first, no AI:** `GET /suggestions/cleanup` proposes
  - tags that look like the same tag – equal after folding case, accents, spaces, dashes, dots,
    underscores and a plural "s" (`tagSimilarityKey`), under the same parent – with the most used
    one as the merge target;
  - tags on no bookmark at all (also not in the trash) and without child tags;
  - collections without bookmarks and sub-collections that are not shared and no smart lists;
  - the number of duplicate groups (the duplicates page already merges them).
- **Reviewable and undoable:** the proposals are listed on Library → Tidy up; each is applied
  with the existing endpoints – tag merge and delete (undoable for 30 days, one "Undo" for all
  tags deleted at once) and collection delete (empty, so nothing can be lost).
- **Left for later:** AI-based restructuring of collections (needs the chat model and a decision
  with the maintainer, like summaries and chat).

## Consequences

- No schema change.
