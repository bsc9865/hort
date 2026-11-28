# 0064 – AI: sort bookmarks into collections

- Status: accepted
- Date: 2026-11-28

## Context

The cleanup assistant (ADR 0056) left "collection restructuring" to the AI part. Moving or
renaming existing collections automatically is risky; the useful, reviewable core is sorting
the bookmarks that are in no collection at all.

## Decision

- **Feature `organize`** (admin switch, off until enabled; personal `aiOrganize`), using the chat
  model.
- `POST /ai/organize` shows the model up to 60 bookmarks without a collection (newest first:
  title, site, tags) and the collection paths (no smart lists), and asks for JSON assignments:
  an existing path, or `NEW: <name>` for a new top-level collection. The answer is validated
  (known numbers once, existing paths case-insensitively, names without slashes, ≤ 60 characters).
  Nothing changes on the server.
- **Review and apply** on Library → Tidy up: every proposal has a checkbox; "Apply" creates the
  new collections and adds the bookmarks with the bulk endpoint (one undo for all).
- Moving bookmarks between existing collections, merging or renaming collections stay manual.
