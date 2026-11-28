# 0045 – Rule engine

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: "Rule engine: on save / on schedule; conditions (domain, URL pattern, title
keywords, source, type); actions (tag, move, add to dashboard group, archive, mark read)".
CLAUDE.md allows automatic changes to user data only through an explicit opt-in rule.

## Decision (with the maintainer)

- **Rules apply their actions directly.** The user created the rule, so it is the opt-in. Tags
  are attached with origin `rule` (confirmed). Daily and manual runs are recorded in the audit
  log and can be undone for 30 days like bulk operations (`POST /bookmarks/bulk/{id}/undo`).
- **Conditions are the search language** (docs/search.md), the same as smart lists (ADR 0044),
  with a live preview of the matches. New operators, also usable in the search box: `url:`
  (part of the address, `*` as wildcard), `source:` (web, extension, import, email, api, share)
  and relative dates for `before:`/`after:` (`30d`, `4w`, `6m`, `1y`).
- **Triggers.** _On save_: new bookmarks (web, extension, bookmarklet, cockpit, shared
  collections), once the metadata job has finished – also when the page could not be loaded –
  so conditions on the title work. _Daily_: once a day over the whole library, checked on the
  backup timer (every 5 minutes); the first run is one day after the rule (or its schedule) is
  switched on, so saving a rule never changes the library by surprise. _Run now_ applies a rule
  at once, also a paused one and also to imported bookmarks.
- **Imports never run rules by themselves** (like webhooks); "run now" catches up on purpose.
- **Actions**: add/remove tags, add to or move to a collection (no smart lists), add to a cockpit
  group, archive the page (if archiving is available and there is no copy yet), move to the
  catalog, mark as read, pin. Up to 10 per rule, 100 rules per user.
- **Idempotent.** A run only touches bookmarks an action would change, so daily rules do not
  bump `updatedAt`, fire webhooks or fill the undo log every day. Changed bookmarks emit
  `bookmark.updated` webhooks.
- **Data model**: table `rules` (name, query, on_save, on_schedule, enabled, actions as JSON,
  last run, last scheduled run). The audit log gains the action `runRule`; its snapshot also
  records read state, pin and the cockpit links a run added. Rules are part of the JSON export
  (optional `rules` array; collection and group ids are mapped on import).

## Consequences

- On-save runs are not recorded for undo (the user edits the single bookmark instead); queued
  page archives are not undone.
- Actions pointing to a deleted collection or group are skipped; the UI shows them as deleted.
- While fixing the JSON import for rules, a gap from ADR 0044 was closed: a folder in a backup is
  no longer mapped onto a smart list of the same name.
