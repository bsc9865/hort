# 0057 – RSS feeds per collection and smart list

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 4: an RSS feed per collection / smart list. Feed readers cannot sign in or send
headers, so the address itself has to be the credential.

## Decision

- **Private, opt-in feed per collection or smart list** (table `feeds`, migration 0026): a
  random 32-character token makes the address `/api/public/feeds/{token}`. `PUT
/collections/{id}/feed` turns it on – or replaces the address, so a leaked one can be revoked
  without turning the feed off – and `DELETE` turns it off. Only the owner manages it.
- **Contents:** RSS 2.0 with an `atom:link` self reference; the 50 newest bookmarks of the
  collection and its sub-collections (trash excluded), or the results of a smart list's search;
  title, link, description and tags – never notes. Item `guid` is the bookmark id. The feed is
  read-only and rate-limited per IP (60 per minute), with `X-Robots-Tag: noindex`.
- Kept apart from share links: shares are web pages with passwords and expiry for people; a feed
  is for programs and works for smart lists too, which cannot be shared (ADR 0044).
- Feed addresses are secrets and not part of the JSON export, like share links.

## Consequences

- The web app offers "RSS feed" on every collection and smart list page.
