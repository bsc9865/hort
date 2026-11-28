# 0061 – Wayback Machine lookup for dead links

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: an optional Wayback Machine snapshot. Hort never talked to a third-party
service before, so the maintainer decided: opt-in, and only look up existing copies – Hort does
not ask archive.org to save pages (which would publish the user's URLs).

## Decision

- **Personal opt-in** `waybackLookup` (Settings → Dead links), off by default.
- **When:** a link becomes `broken` and has no archived copy of its own → one job
  `wayback-lookup` asks the availability API (`WAYBACK_API_URL`, default
  `https://archive.org/wayback/available`) for the snapshot closest to when the bookmark was
  saved. Only the address and that date are sent. Turning the setting on looks up the broken
  links found so far (at most 500 at once).
- **Once per broken period:** the result (or "none") is stored on the link check
  (`wayback_url`, `wayback_checked_at`, migration 0029); a link that works again forgets it, so a
  later break asks again. Only `https://web.archive.org/…` addresses with a 2xx snapshot are
  accepted.
- **Shown** on the "Link broken" badge as "Copy at archive.org" when there is no own copy (the own
  copy wins).

## Consequences

- "Snapshot on save (per collection)" from the roadmap is deliberately not built.
