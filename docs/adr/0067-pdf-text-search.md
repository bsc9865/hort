# 0067 – Search inside uploaded PDFs

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: search inside PDFs and images (OCR, optional). The maintainer approved `unpdf`
(text extraction, no dependencies); OCR with Tesseract was left out as too heavy.

## Decision

- After a PDF upload (ADR 0060) the job `extract-pdf-text` reads its text layer with `unpdf`
  (all pages, whitespace collapsed, up to 1,000,000 characters) into the new column
  `bookmarks.file_text` (migration 0032). A trigger copies it into the `content` column of the
  full-text index – the same column archived page text uses – so `archive:only` and the excerpt
  ("In the archived page") work for PDFs too. The update keeps `updated_at`.
- The semantic index (ADR 0047) embeds the PDF text when there is no archived page; the job
  drops the bookmark's embedding so it is computed again with the text.
- Broken, encrypted or scanned PDFs without a text layer simply stay unsearchable by content.
- Restoring a JSON export queues the extraction again for PDFs whose file is present.
- Table rebuilds of `bookmarks` must recreate the new trigger and refill `content` from
  `file_text` as well as from the snapshots (see ADR 0034).

## Consequences

- OCR for scanned PDFs and images is not part of Hort for now.
- PDFs saved as web links are covered by the archive (their page text), not by this job.

## Follow-up: e-books (2026-12-08)

Uploaded EPUBs are recognized by their bytes (the uncompressed `mimetype` entry that starts every
EPUB) and keep the type `file` with `application/epub+zip`. The same background job reads their
chapters in the package's reading order (container.xml → OPF spine; every XHTML file in name order
as a fallback), drops markup, scripts and styles, decodes entities and stores the text in
`file_text` – no new dependency, the importers' ZIP reader with its size limits is reused.

Transcripts of YouTube videos were considered as well (Raindrop.io searches them) and left out:
YouTube no longer hands out caption files without a token of its own player, and the remaining
ways use its internal, undocumented interfaces – not something Hort should depend on or work
around.
