# 0058 – Spaced-repetition review for highlights

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 4: spaced-repetition review for highlights.

## Decision

- **State on the highlight** (migration 0027, four `ADD COLUMN`s, no rebuild): next review date
  (null = never reviewed, due now), interval in days, ease in percent, successful reviews in a
  row. Every highlight takes part; there is nothing to switch on.
- **Simplified SM-2** (`nextReview`, pure and tested): grades `again` (tomorrow, streak and ease
  down), `hard` (×1.2, ease −15), `good` (1 → 3 days → interval × ease), `easy` (a third
  further, ease +15); ease stays ≥ 1.3×, intervals between 1 day and 10 years. No intraday
  learning steps: highlights are things you read, not vocabulary.
- **API:** `GET /highlights/review` (due ones, oldest due first, 20 per session, with the count)
  and `POST /highlights/{id}/review` with the grade. Reviewing does not change `updatedAt`.
- **Web:** Highlights → "Review (N due)" opens one card at a time (text, source, note on demand);
  keys 1–4 grade it. Also in the command palette.
- **Export:** highlights carry an optional `review` object; imports restore it.
