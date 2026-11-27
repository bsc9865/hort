# 0041 – Webhooks

- Status: accepted
- Date: 2026-11-27

## Context

The roadmap asks for webhooks on bookmark created/updated/deleted, so Hort can feed automations
(n8n, Home Assistant, own scripts) without polling. URLs are user input, so delivery must be safe
against SSRF, and a slow or dead receiver must not affect Hort.

## Decision

- **Per user**, up to 20, each with a name, URL, subscribed events and its own signing secret
  (`whsec_…`, shown once; replaceable). Tables `webhooks` and `webhook_deliveries` (migration
  0017); webhooks and their log go with the account.
- **Events at the API edge**: the routes that create, change or delete bookmarks emit after their
  transaction (`emitBookmarkEvent`); trash retention emits for what it purges. Each event becomes
  one delivery row per subscribed webhook with the JSON body fixed at that moment, plus a job in the
  SQLite queue – nothing is sent inside a request. Without webhooks the cost is one small query.
- **Not emitted**: imports (would flood receivers with thousands of requests), tag manager
  operations and background metadata updates. Documented in `docs/webhooks.md`.
- **Delivery**: `POST` through `safeFetch` (DNS-pinned SSRF guard, private networks only with
  `ALLOW_PRIVATE_NETWORKS`), 10 s timeout, no redirects, response body capped. A non-2xx answer or a
  network error retries with the queue's exponential backoff, 6 attempts in total.
- **Signature** `Hort-Signature: t=<unix seconds>,v1=<HMAC-SHA256("<t>.<body>")>` (the Stripe
  scheme receivers know): authenticity plus a timestamp against replays. `Hort-Delivery` is stable
  across retries for de-duplication.
- **Self-protection**: after 15 failed deliveries in a row a webhook turns itself off
  (`disabledReason: failures`); turning it on resets the counter. The newest 50 deliveries are
  kept per webhook for the log.

## Consequences

- At-least-once delivery, possibly out of order under retries; receivers de-duplicate by `id`.
- Bulk actions on many bookmarks create one delivery per bookmark; batching events into one request
  could be added later as an option.
