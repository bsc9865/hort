# 0028 – Duplicate finder and merge

- Status: accepted
- Date: 2026-11-26

## Context

The roadmap asks for a duplicate finder with merge that keeps tags, notes and collections.
Imports from several browsers and tools easily produce the same link many times. Every bookmark
already stores `normalizedUrl` (http/https, `www.`, default ports, fragments, trailing slashes,
tracking parameters and parameter order ignored; `normalizeUrl` in `@hort/shared`), indexed per user.

## Decision

- **Finding**: `GET /api/bookmarks/duplicates` groups the user's bookmarks (library and catalog,
  not the trash) by `normalizedUrl` with `GROUP BY … HAVING count(*) > 1` on the existing index;
  largest groups first, at most 100 per response (`totalGroups` tells how many exist).
- **Suggestion**: each group suggests the bookmark to keep (`suggestKeep`, pure): one placed in
  the cockpit beats one that is active, then more tags/collections and a note; the oldest wins
  ties. The UI preselects it; the user can pick another.
- **Merge**: `POST /api/bookmarks/merge` `{ keepId, mergeIds }` in one transaction. The kept
  bookmark gets the union of tags (with their origin) and collections, the cockpit places of the
  others (a copy in a group the kept bookmark is already in is removed), the notes appended
  (de-duplicated, separated by `---`, within the note size limit), empty title/description and
  images filled from the others, the summed open count, the latest open date, the most advanced
  read state, "pinned" if any was, "active" if any was, and the oldest save date. Any ids may be
  merged (not only same-address ones), so clients can merge near-duplicates too.
- **Safety instead of undo**: merged bookmarks move to the **trash** with their own data intact
  rather than being deleted, so a wrong merge can be repaired by restoring them. The kept
  bookmark's merged fields stay; a full undo (as in ADR 0027) was not worth a second snapshot
  format.
- **UI**: a "Duplicates" page next to library/catalog/trash and in the command palette; one card
  per group with radio buttons for the bookmark to keep, plus "Merge all as suggested" (with a
  confirmation) for cleaning up after an import.

## Consequences

- Merging is not undoable in one step; the trash keeps the merged copies for the configured
  retention.
- Near-duplicates that normalize differently (e.g. different paths for the same article) are not
  found automatically; that would need content similarity (later, with the archive or AI).
