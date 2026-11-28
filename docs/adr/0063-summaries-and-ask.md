# 0063 – Summaries and "Ask your library"

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: summaries of archived pages, and chat with the library whose answers cite
bookmarks. Decided with the maintainer: both on request (no background summaries), enabled by
the admin, each person can turn them off.

## Decision

- **Switches:** instance features `summaries` and `chat` (off until the admin turns them on; they
  need the chat model), personal `aiSummaries` and `aiChat` (on). Older stored AI settings read as
  "off".
- **Summaries:** `POST /bookmarks/{id}/summary` sends the archived reader text (up to 12,000
  characters) with title and URL to the chat model and asks for 3–5 sentences in the account
  language; the answer is cleaned (no "Summary:" prefix or quotes) and stored in `summaries`
  (migration 0030, one per bookmark, replaced on asking again). Bookmarks carry `summary`; the JSON
  export includes it. Without an archived text the request fails with CONFLICT.
- **Ask your library:** `POST /ai/ask` with a question and earlier turns (at most 6). Retrieval:
  the 8 best bookmarks by reciprocal rank fusion of semantic neighbours of the question (when
  semantic search is usable) and keyword matches ranked by how many of the question's words
  they contain; trash excluded. Each source gives the model up to 1,500 characters of
  description, summary, note and archived text. The prompt demands answers from the sources only,
  citations like [1], and "the sources do not say" otherwise. `sources` lists the cited bookmarks.
  No streaming: one request, one answer (a local model may take a while).
- **Web:** "Summarize" on archived bookmarks with the stored summary under a "Summary · AI"
  disclosure; Library → Ask (only while the feature is on) and the command palette.

## Consequences

- What reaches the model server is documented in docs/ai.md (privacy).
- The MCP server (ADR 0053) does not expose "ask" – assistants have their own model and use
  search and get_bookmark instead.
