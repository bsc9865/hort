# 0097 – Sending new bookmarks to the Wayback Machine

Status: accepted (2026-12-09)

## Context

Linkwarden and linkding can submit saved pages to the Internet Archive. Hort only looked up
copies there for dead links (ADR 0061). A public copy at archive.org complements Hort's own
archive: it survives the Hort server, and others can see the page too.

## Decision

- **Opt-in per person** (`waybackSave`, off by default), next to the Wayback lookup under
  Settings → Bookmarks → Dead links, with a hint that the copy is public.
- After a new bookmark's metadata job (the same moment rules and AI suggestions run), a
  `wayback-save` job requests `WAYBACK_SAVE_URL/<address>` ("Save Page Now", default
  `https://web.archive.org/save`), anonymously, without waiting for the result. Rate limits and
  server errors are retried once.
- **Never sent:** addresses that resolve to private, reserved or unknown hosts – always with the
  public-only rule, even when the administrator lets Hort fetch private networks
  (`ALLOW_PRIVATE_NETWORKS`) – and domains on the person's archive exclusion list. Intranet
  addresses must not leave the house.
- No result is stored; the lookup (ADR 0061) finds the copy when it is needed.

## Consequences

- Imports do not trigger it (they skip the on-save steps), so a big import does not flood
  archive.org.
