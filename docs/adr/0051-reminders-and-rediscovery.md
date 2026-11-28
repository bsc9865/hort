# 0051 – Reminders and rediscovery

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: reminders / a resurface date per bookmark, a weekly digest (in-app, optional
email), "on this day" and a random rediscovery widget.

## Decision

- **`remindAt` on the bookmark** (nullable timestamp, migration 0024 – a plain `ADD COLUMN`, no
  table rebuild, so the full-text triggers stay). Settable on create and PATCH (`null` removes
  it); part of the bookmark API and the JSON export (optional field, older files import as
  before). The web app picks a date; the reminder falls due at 9:00 local time that day.
- **Search:** `is:reminder` (has one) and `is:due` (date has come) – usable in smart lists and
  rules.
- **`GET /rediscover`** returns due reminders, those of the next 7 days, bookmarks saved on this
  calendar day in earlier years (`utcOffset` makes "this day" the person's local day), three
  random bookmarks from library and catalog, and the week in numbers (saved, opened).
- **Web:** a page Library → Rediscover (also in the command palette) with "Done", "In a week",
  "In a month" for due reminders and "Show others" for the random pick; the cockpit shows a quiet
  hint while reminders are due; list items show a reminder badge.
- **Weekly digest = the "Your week" section of that page.** Sending it by email needs an SMTP
  setup and probably a new dependency; that is left for a later decision with the maintainer,
  as is saving by email.

## Consequences

- No background job: due reminders are computed when the page or the cockpit asks.
