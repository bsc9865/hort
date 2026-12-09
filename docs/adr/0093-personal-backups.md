# 0093 – Personal backups to WebDAV

Status: accepted (2026-12-09)

## Context

Raindrop.io backs each person's library up to Dropbox or Google Drive. Hort has the
administrator's server backup (ADR 0039) and a manual export, but nothing that keeps a person's
own copy somewhere of their choice without them thinking of it.

## Decision

- **Per person, to WebDAV.** Each person may enter a WebDAV folder (Nextcloud, ownCloud, most
  NAS systems, many hosted drives), a user name and a password; their complete JSON export
  (the same as Settings → Export → JSON, importable anywhere) is written there daily or weekly,
  and older exports beyond **Keep** are deleted – only files named `hort-export-…Z.json`, nothing
  else in the folder is touched. Dropbox and Google Drive need OAuth apps registered with those
  companies; WebDAV covers self-hosted storage without that.
- **Stored in its own table** (`user_backups`, removed with the account). The password is kept
  like the server backup's secrets (the maintainer chose database storage there) and never
  returned (`hasPassword`; omitted means keep, empty removes it). The settings are not part of
  the JSON export: they are this server's configuration, not the person's data, and contain a
  secret.
- **SSRF guard applies.** Unlike the administrator's backup targets, the address comes from any
  user, so requests go through the guarded fetch: private and reserved addresses are refused
  unless the administrator sets `ALLOW_PRIVATE_NETWORKS`, and redirects are refused (they could
  carry the password elsewhere). The maintainer chose this over always allowing home-network
  addresses.
- **The administrator can switch it off** (`/api/admin/user-backups`, on by default, the
  maintainer's choice); then no personal backup runs and the settings are kept.
- **Schedule:** the five-minute timer queues a `user-backup` job for each person whose last run
  is a day (or week) ago; **Back up now** queues one at once. The last result (time, file or
  error) is shown in the settings.

## Consequences

- No new dependency; the WebDAV calls (MKCOL, PUT, PROPFIND, DELETE) reuse the guarded fetch,
  which now allows those methods.
- The export is built in memory; fine for libraries of tens of thousands of bookmarks.
