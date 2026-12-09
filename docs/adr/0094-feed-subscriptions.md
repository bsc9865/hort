# 0094 – Subscribing to RSS and Atom feeds

Status: accepted (2026-12-09)

## Context

Linkwarden and Karakeep follow RSS feeds and turn new entries into bookmarks. Hort could only
publish feeds of collections ("RSS feed per collection" in the roadmap). People follow blogs, news
sites and YouTube channels (which offer feeds) and want new articles in their library without
saving each by hand.

## Decision

- **Per person, in the settings** (`/api/subscriptions`): a feed address, an optional collection
  and tags for every new entry, a pause switch. Subscribing fetches the feed once to check it is
  RSS 2.0, RSS 1.0 or Atom and to read its title; anything else is refused with a clear message.
- **What gets saved:** the newest five entries when subscribing (not a feed's whole history), then
  every unseen entry, at most 50 per check. Entries are remembered by their guid/id (their link
  when they have none) in `feed_subscription_items`, so an entry whose bookmark was deleted does
  not come back, and an address already saved is skipped as in imports.
- **How:** the existing batch save (`createBookmarksBatch`) with the source `import` – a new
  source value would change the check constraint of `bookmarks` and force a rebuild of that
  table with its search index and sync triggers, not worth it for a label. Metadata, rules,
  archiving on save and webhooks run as for other saved bookmarks.
- **When:** the five-minute timer queues a `check-feed` job for every enabled subscription last
  checked an hour ago; **Check now** queues one at once. Requests are conditional (ETag,
  Last-Modified), go through the SSRF guard (private addresses only with
  `ALLOW_PRIVATE_NETWORKS`), have a 20 s timeout and a 5 MB limit. The last result is shown.
- **Parsing** with linkedom, which the server already uses – no new dependency.

## Consequences

- Unsubscribing keeps the bookmarks; the remembered entries go with the subscription.
- Feeds are fetched by the server, like page metadata – the person's IP is not involved, the
  server's is.
