# 0049 – Usage tracking per link

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3 (rediscovery): count how often and when a link is opened – local only – as the
basis for suggestions such as "often used → cockpit" and "unused for months → catalog". The
columns `open_count` and `last_opened_at` existed since phase 1 (exported and imported, summed
when merging duplicates) but nothing filled them.

## Decision

- **Clients report openings:** `POST /bookmarks/{id}/opened` (204) raises the count and sets
  the time. It does not touch `updated_at`, so opening a link does not reorder lists or make the
  semantic index (ADR 0047) re-embed it. Trashed bookmarks and people with `trackOpens` off are
  ignored server-side.
- **Where:** the title link in library lists, cockpit links (also opened with Enter from the
  filter), bookmarks opened from the command palette, the extension's new-tab cockpit and quick
  find. Middle clicks count too. Requests use `keepalive`, so they finish while the page
  navigates or the quick-find window closes; failures are logged as warnings and never block
  opening. The browser itself is not watched (no history permission): only openings from Hort.
- **Local only:** the data stays in the instance's database and goes nowhere else. Each person
  can turn counting off (Settings → Usage); existing counts are kept and stay in the export.
- **Search:** `opened:30d` (opened within), `-opened:6m` (not opened for six months, never
  opened included), `opens:5` (at least five times), `is:unopened`. Rules (ADR 0045) can use them,
  e.g. an opt-in rule that moves long-unused bookmarks to the catalog.
- The list shows "opened 3 times, last on …" once a bookmark was opened.

## Consequences

- No schema change. Suggestions built on this data come separately.
