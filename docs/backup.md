# Automatic backups

**Settings → Automatic backups** is shown to administrators. A backup is one ZIP file named
`hort-backup-<UTC time>.zip` containing:

| File                          | What                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `hort.db`                     | the complete SQLite database (all users, settings, search index), consistent   |
| `exports/<email>.json`        | one [JSON export](export-format.md) per user – importable on any Hort instance |
| `uploads/…`                   | the uploaded files (images, PDFs, other files)                                 |
| `manifest.json`, `README.txt` | Hort version, time, restore notes                                              |

Archived page copies (`/data/archive`) and favicons/previews (`/data/assets`) are **not**
included, they can be large; back up the data volume for them, or archive pages again.

## Schedule and retention

Daily or weekly at a full hour in the server's time zone (`TZ`, default UTC). After a successful
backup the oldest Hort backups beyond "keep" are deleted at the target – other files there are
never touched. A missed time (server was off) is caught up within five minutes of starting.
"Back up now" runs one immediately; the last result is shown with the reason if it failed.

## Destinations

- **Local folder**: `/data/backups` by default, or any absolute path in the container – mount a
  NAS share or a second disk there, e.g. `- /mnt/backup/hort:/backups` and set `/backups`.
  Local backups can be downloaded from the settings page.
- **WebDAV**: the URL of a folder, e.g. Nextcloud
  `https://cloud.example.org/remote.php/dav/files/<user>/hort-backups/` with an app password.
  The folder is created if missing.
- **S3-compatible**: AWS S3, Backblaze B2, Wasabi, MinIO, Garage … Endpoint URL, bucket, region
  (`us-east-1` if your server does not care), optional folder prefix, access key and secret.
  Turn on path-style addresses for most self-hosted servers. Give the key only access to that
  bucket (put, list, delete).

Passwords and secret keys are stored in the database (readable only to Hort) and never sent
back to the browser; leave the field empty to keep the stored value. Targets in your own
network are allowed (it is an administrator setting).

## Restore

**Whole instance** (same or new server):

```sh
docker compose stop hort
unzip hort-backup-….zip 'hort.db' 'uploads/*'
docker run --rm -v hort_hort-data:/data -v "$PWD":/backup debian:trixie-slim \
  sh -c 'rm -f /data/hort.db-wal /data/hort.db-shm && cp /backup/hort.db /data/hort.db \
    && mkdir -p /data/uploads && cp -r /backup/uploads/. /data/uploads/ \
    && chown -R 1000:1000 /data/hort.db /data/uploads'
docker compose start hort
```

(Skip the uploads part if the backup has no `uploads` folder.)

**One account**: sign in on any Hort instance and import `exports/<email>.json` under
**Settings → Import**. Uploaded files are linked again only if that account already has them
(a security measure, ADR 0078); restore the whole instance to get them back.
