# 0055 – Content-change detection

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: content-change detection (snapshot hash diff) with notification.

## Decision

- **Opt-in per bookmark** (`watchChanges` on create and PATCH; "Watch the page for changes" in
  the edit dialog). Watching many pages costs requests to other sites, so it is never on by
  default. A row in the new table `page_watches` means "watched" (migration 0025 – a new table,
  so `bookmarks` is not rebuilt).
- **Weekly check without a browser:** the job `watch-pages` (queued hourly with the cleanup
  timer, and right after watching starts) fetches due pages through the SSRF-protected
  `safeFetch` (5 MB, 20 s) and extracts the main text as paragraphs: the Readability article if
  there is one, otherwise the text blocks of the body without `nav`, `header`, `footer`,
  `aside`, forms and scripts – the parts that change on every visit. Their SHA-256 is compared
  with the last version. Failures (404, not HTML, no text) are recorded and retried after a day.
  The archive is not touched: re-archiving on every change would replace the copy the user may
  want to keep.
- **On a change** the previous paragraphs are kept for a paragraph diff (LCS, at most 2,000
  paragraphs per version, unchanged runs shortened to one paragraph of context), the change is
  marked unseen, and a new webhook event `bookmark.changed` fires.
- **Notification in the app:** a "Page changed" button on the bookmark opens the diff with
  "Seen"; Library → Rediscover lists changed pages; search `is:watched` and `is:changed`.
- **API:** `watch` on every bookmark (null when not watched), `GET /bookmarks/{id}/changes`,
  `POST /bookmarks/{id}/changes/check` (check now), `POST /bookmarks/{id}/changes/seen`. The JSON
  export marks watched bookmarks (`watched: true`); an import starts them over with a new
  baseline.

## Consequences

- Email notification is not part of this (no SMTP yet), as for the weekly digest (ADR 0051).
