# 0072 – Color search for image bookmarks

- Status: accepted
- Date: 2026-11-29

## Context

Roadmap phase 4: visual search by dominant color for image bookmarks (uploads, ADR 0060).
Decoding JPEG, WebP and the like on the server would need an image library (a new native
dependency) or the archiver's Chromium, which is optional.

## Decision

- **The browser measures, the server stores.** The web app scales the image down to 48×48 on a
  canvas and picks the most frequent color name – a colorful one when it covers at least a fifth
  of the image, so a blue subject on a white background counts as blue – and stores the average
  of those pixels with `PUT /bookmarks/{id}/color` (images only). This happens right after an
  upload, and once for older or imported images when they appear in a list.
- Twelve color names (`colorBucket` in `packages/shared`, by hue and lightness). The bookmark
  keeps the hex value (`file.color`, shown as a dot) and its name (`file_color_bucket`) for the
  search operator `color:` (German `farbe:` and German names work too).
- Export: `file.color` in the JSON export (optional, older files import fine).

## Consequences

- Images uploaded only through the API get a color once the web app lists them, or if the
  client sets it.
- While fixing the export round trip for this, notes and files turned out to be skipped by the
  Hort JSON import (their `hort:` addresses are no web addresses); they now import with a new
  address for their new id, and re-importing into the same account skips them as duplicates.
