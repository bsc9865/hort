# 0068 – Imports from X, Reddit, YouTube and Hacker News

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: social saves import – X/Twitter, Reddit, YouTube "Watch later", Hacker News
favorites – via exports or APIs where possible.

## Decision

- **Official data exports, recognized by content** in the existing import (ZIP):
  - X archive: `data/bookmarks.js` and `data/like.js` (`window.YTD… = [...]`) → links to the
    posts (`https://x.com/i/web/status/<id>`), likes with their text as title; collections
    "X / Bookmarks" and "X / Likes".
  - Reddit data export: `saved_posts.csv` and `saved_comments.csv` (permalinks; the export has no
    titles, so the readable part of the permalink stands in) → "Reddit / Saved posts|comments".
  - YouTube playlists from Google Takeout (`…/playlists/<name>-videos.csv`, older exports with
    a header block are understood), "Watch later" included → "YouTube / <playlist>", with the
    date each video was added.
    Titles, favicons and previews follow through the metadata job as for every import.
- **Hacker News has no export.** `POST /imports/hackernews` with a user name reads the public
  favorites pages (`/favorites?id=…`, up to 10 pages / 300 stories) through the SSRF-protected
  fetcher and imports them into "Hacker News"; text posts link to their discussion. It is the only
  request to news.ycombinator.com and happens only on this explicit action (`HACKERNEWS_URL`
  exists for tests).
- No API access with personal credentials (X and Reddit APIs need paid or registered apps).

## Consequences

- New import formats `twitter`, `reddit`, `youtube`, `hackernews` in the import result.
