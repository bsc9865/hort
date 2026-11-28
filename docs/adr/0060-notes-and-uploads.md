# 0060 – Notes, images, PDFs and files

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 2: save notes, images, PDFs and files (uploads with size limits). The bookmark
types `note`, `image`, `file` and `pdf` existed in the schema since phase 0 but nothing created
them. Decided with the maintainer: 25 MB per file by default, stored in the data directory.

## Decision

- **Same table, internal addresses.** Notes and uploads are bookmarks (tags, collections, search,
  rules, sharing of metadata, export all keep working) with an internal address `hort:note/<id>`
  or `hort:file/<id>` instead of a web URL. Background jobs that need a web page skip them:
  metadata, link checks, archiving, change detection; the cockpit (also the extension's new tab
  page) only holds web links; rules do not add them to the cockpit or archive. A note's URL
  cannot be changed into a web address.
- **API:** `POST /notes` (title, Markdown, tags, collections); `POST /uploads` (multipart: file,
  title, note, comma-separated tags, collection). The type comes from the bytes – images (PNG,
  JPEG, GIF, WebP, AVIF; not SVG) and PDFs –, everything else is a `file`. Images are their own
  preview. `file` on every bookmark describes the upload.
- **Storage:** content-addressed under `DATA_DIR/uploads` (SHA-256), separate from the shared
  image cache, because uploads are private: `GET /bookmarks/{id}/file` serves them to the owner
  only. Limit `UPLOAD_MAX_MB` (default 25), checked before multipart parsing. Files no bookmark
  references any more are removed by the hourly cleanup (only when older than an hour).
- **Serving safely:** PDFs, common images and plain text open in the browser, everything else
  is an `application/octet-stream` download; file names are sanitized (`Content-Disposition` with
  an ASCII fallback); `nosniff`; a sandboxing CSP (for PDFs one that keeps the browser's viewer
  working).
- **Backups and export:** uploads are the one kind of file that cannot be fetched again, so the
  backup ZIP contains them (`uploads/…`). The JSON export describes each file (name, type, size,
  content hash); a restore on an instance that has the files links them again. The browser
  HTML export leaves notes and uploads out (browsers cannot open them); Markdown and Obsidian
  exports show notes as text.

## Consequences

- Text inside PDFs is not searched yet (roadmap: search inside PDFs and images, OCR).
- Files in shared collections are not downloadable by other members yet (owner only).
