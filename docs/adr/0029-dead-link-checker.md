# 0029 – Dead link checker

- Status: accepted
- Date: 2026-11-26

## Context

The roadmap asks for a scheduled dead link checker with a status badge and a list of broken
links. Checking means requesting every saved page regularly, so it has to be polite to other
sites, safe (SSRF) and free of false alarms. Defaults were agreed with the maintainer.

## Decision

- **Table `link_checks`**: the latest result per bookmark (state, HTTP status, final URL,
  transient failures in a row, `checkedAt`, `nextCheckAt`); no history. Deleted with the
  bookmark and reset when its URL changes. Exposed as `linkCheck` on every bookmark.
- **Request**: `HEAD`, falling back to `GET` (stopped after the headers) when `HEAD` answers
  non-2xx or the connection fails – many servers mishandle `HEAD`. Same SSRF-protected
  `safeFetch` as metadata (private addresses blocked unless `ALLOW_PRIVATE_NETWORKS`), up to 10
  redirects, 15 s timeout.
- **States** (`classify`, pure): 2xx at the same normalized address → `ok`, at another →
  `redirect` (with `finalUrl`); 404/410/451 or an unknown host → `broken` at once; timeouts,
  network errors, 5xx, 408/425/429 → `failing` first and `broken` on the second failure in a row;
  other 4xx (401, 403 …) → `ok` (the page exists); blocked addresses → `blocked`.
- **Schedule**: `ok`/`redirect`/`blocked` again after 30 days ± 3 (jitter, so a large import does
  not come due at once again), `broken` after 7 days, `failing` the next day.
- **Running**: the hourly maintenance enqueues one `link-check-batch` job (dedupe key, priority
  −1 so metadata of new bookmarks goes first). It checks due links in batches of 50 for at most
  15 minutes, never-checked first. Up to 4 hosts in parallel; requests to the same host one after
  another, 2 s apart.
- **Switches**: on by default; per user (`linkCheckEnabled` in the settings) and for the whole
  instance (`LINK_CHECK=false`, which also disables manual checks). The env var follows the
  existing unprefixed naming (`ALLOW_PRIVATE_NETWORKS`).
- **API/UI**: `POST /bookmarks/{id}/check` (synchronous, 30/min), `POST /link-checks/run`
  (everything due now), `GET /link-checks/summary`; search operators `is:broken` and
  `is:redirect`, a "Broken links only" filter, a badge with "check again" on broken and
  redirected bookmarks, and a settings section with counts.
- **Not exported**: results are derived data and are rebuilt by the next checks.

## Consequences

- A first run on a large library takes a few hours (15 minutes per hour), which spreads the load.
- Replacing a redirected URL and offering an archived copy for dead links are phase 3.
