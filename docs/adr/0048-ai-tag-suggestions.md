# 0048 – AI tag suggestions

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: tag suggestions the user confirms or rejects, learning from confirmations.
CLAUDE.md: AI only ever suggests; changes to user data need confirmation. Builds on the provider
settings of ADR 0047 (chat model, `tagSuggestions` feature switch, personal `aiTagSuggestions`).

## Decision

- **Separate table `tag_suggestions`** (bookmark, tag key, name, state `open` | `rejected`)
  instead of unconfirmed rows in `bookmark_tags`. The domain model planned `confirmed = false`
  links, but then every tag query (tag list and counts, `tag:` search, shares, rules, merges,
  duplicates, export) would have to filter them, and a suggested new tag would need a `tags` row
  before the user wants it. A table of its own keeps suggestions invisible until accepted.
  `bookmark_tags.origin`/`confirmed` stay: accepted suggestions become links with origin `ai`
  (confirmed), so the export still says where a tag came from.
- **When:** once per new bookmark (not imports), queued after the metadata job like the on-save
  rules (ADR 0045), as job `ai-suggest-tags` (deduplicated per bookmark, 3 attempts, a missing
  model fails for good). On demand via `POST /bookmarks/{id}/tag-suggestions` (synchronous, up to
  two minutes) for older bookmarks or to ask again; it replaces the open suggestions.
- **Prompt:** title, URL, description, note, start of the reader text, the bookmark's tags and
  the person's 150 most used tags; the model answers JSON `{"tags": [...]}`. Parsing is lenient
  (code fences, prose, bare arrays) and returns nothing rather than failing on garbage; at most
  five tags, spelled like an existing tag when they match one case-insensitively.
- **Learning** without training: accepted tags enter the vocabulary the model is shown (ordered
  by use); rejected names are remembered per bookmark and never suggested again for it. Typing a
  suggested tag yourself settles the suggestion too.
- **API:** `suggestedTags` on every bookmark (default `[]`, so older clients keep parsing);
  `POST /bookmarks/{id}/tag-suggestions/decision` with `accept` / `reject` lists, which also
  works after AI was switched off. New error codes `AI_UNAVAILABLE` (409) and
  `AI_PROVIDER_FAILED` (502).
- **Off by default** for the instance: suggestions call the chat model for every saved bookmark,
  so the admin switches them on explicitly (the semantic search default stays on once AI is
  enabled). Suggestions are derived data and not part of the export.

## Consequences

- Migration 0022 adds `tag_suggestions` (cascade on bookmark delete).
- The list shows suggestions under a bookmark with accept/reject buttons; the edit dialog offers
  "Suggest tags". Hidden when the server disables AI.
- Summaries and chat stay open (decided with the maintainer later).
