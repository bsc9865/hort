# 0050 – Tidy-up suggestions from usage

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3 (rediscovery): "frequently used → dashboard; unused for N months → catalog
(always as suggestion)". Builds on usage tracking (ADR 0049).

## Decision

- **A page, not automation:** Library → Tidy up (`/tidy`, also in the command palette) lists
  - _often used_: opened at least 5 times, the last time within 30 days, not in the cockpit (at
    most 10, most opened first) – "Add to cockpit" opens the usual placement dialog;
  - _long unused_: active, not pinned, not in the cockpit, and no activity for N months (setting
    `catalogSuggestMonths`, default 6, 0 = off; up to 100 shown, oldest first) – "Move to
    catalog" one by one or all shown at once, through the bulk endpoint, so it can be undone.
    Anyone who wants it automatic can write a rule (ADR 0045) with `-opened:6m`.
- **"Unused" only counts what Hort could observe:** the latest of last opening, last edit,
  saving, and `usageTrackingSince` – an instance setting written by migration 0023 when this
  version first starts. Without it, every bookmark of an existing instance would look unused on
  day one, because openings were not counted before.
- **Declining is remembered:** "Don't suggest" / "Keep" store a row in `usage_dismissals`
  (bookmark, kind); that bookmark is not suggested again for that kind.
- **API:** `GET /suggestions/usage`, `POST /suggestions/usage/dismiss`. Dismissals are not part
  of the export (they only steer suggestions).

## Consequences

- Migration 0023: table `usage_dismissals` and the `usageTrackingSince` instance setting.
- The suggestions need some weeks of use before they say much; the settings explain that counting
  started recently.
