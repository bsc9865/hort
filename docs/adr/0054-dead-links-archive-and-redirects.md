# 0054 – Dead links offer the archive; redirects update the address on confirmation

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: a dead link should automatically offer the archived copy; a detected redirect
should update the URL – with confirmation.

## Decision

- **Dead link with an archived copy:** the "Link broken" badge in the library links to the
  archive page of the bookmark ("Open archived copy"). Nothing is fetched from third parties; a
  Wayback Machine fallback for bookmarks without an own copy is a separate roadmap item (it needs
  a decision on talking to archive.org).
- **Redirect:** the "Redirects to …" badge has "Use new address". The click is the confirmation;
  it is an ordinary `PATCH /bookmarks/{id}` with the final URL, so the old link check result is
  dropped, metadata is fetched again (user-entered title and description stay) and webhooks fire
  as for any edit. There is no bulk "apply all": redirects to login or consent pages are common
  and should be looked at one by one.

## Consequences

- No API change. The E2E fixture site gained `/moved` (301) and `/vanishing/<name>` pages that
  can be switched off.
