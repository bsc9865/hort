# 0039 – Automatic backups

- Status: accepted
- Date: 2026-11-27

## Context

The roadmap asks for scheduled backups (JSON export + database file) to a local path, WebDAV or
S3-compatible storage. Self-hosters forget manual backups; one setting should be enough. No
external services or new dependencies are allowed.

## Decision

- **Instance-wide, for administrators** (`/api/admin/backup`, browser session only): the database
  file holds every user's data, so this is not a per-user setting. Stored in `instance_settings`.
- **One ZIP per backup**: a consistent snapshot through SQLite's online backup API (safe while the
  app writes), one JSON export per user (portable, importable anywhere), a manifest and restore
  notes. Written by an own streaming ZIP writer (deflate, data descriptors, no ZIP64, so < 4 GiB)
  to a temporary folder under `DATA_DIR/backups/.tmp`, never fully in memory. Archive files and
  assets are left out: they can be huge and can be re-created.
- **Targets without dependencies**: local folder (copy), WebDAV (`MKCOL`, `PUT` streamed,
  `PROPFIND` for retention, `DELETE`, Basic auth), S3 (SigV4 signed with `node:crypto`, tested
  against the AWS example; `UNSIGNED-PAYLOAD` so the upload streams; ListObjectsV2 by prefix).
  Endpoints are set by the administrator and may be in the private network (NAS), so the SSRF
  guard for user-supplied URLs does not apply; redirects are refused.
- **Secrets** (WebDAV password, S3 secret key) live in the database – the maintainer chose this
  over environment variables for ease of use. The API never returns them (`hasPassword`,
  `hasSecretAccessKey`); omitted means keep, empty means remove.
- **Schedule**: daily or weekly at a full hour in the server's time zone (`TZ`). A check every
  five minutes queues the `backup` job when the latest slot is newer than both the last run and
  the time the settings were saved (so turning it on does not start a backup at once, but a slot
  missed while the server was down is caught up). The job runs once (no retries) and records the
  result, including the error message.
- **Retention**: after a successful upload, Hort backups beyond `keep` (by name = time) are
  deleted at the target; other files are never touched.

## Consequences

- Restoring an instance is "replace `hort.db`"; restoring one account is a JSON import.
- No encryption of the archive yet: it is as sensitive as the data volume. Client-side
  encryption (age/password) can be added later as an option.
- Databases above 4 GiB need ZIP64 (not supported yet; the backup then fails with a clear error).
