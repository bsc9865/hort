# 0047 – Optional AI and semantic search

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: provider settings (Ollama, OpenAI-compatible endpoint, own key, per-feature
toggles, kill switch), semantic search with hybrid ranking, and "find similar". CLAUDE.md: AI is
optional, off by default, local-first and transparent; it only ever suggests.

## Decision (with the maintainer)

- **No new dependency.** `packages/ai` talks to Ollama (`/api/embed`, `/api/chat`) and
  OpenAI-compatible APIs (`/embeddings`, `/chat/completions` under the configured base URL) with
  plain `fetch` through the server's safe fetch. No SDK.
- **Vectors without sqlite-vec** (deviation from the stack table in CLAUDE.md, approved by the
  maintainer): embeddings are L2-normalized float32 BLOBs in a table `embeddings` (bookmark,
  user, model, dimensions, text hash, updated at) and are compared in memory per user
  (`VectorMatrix`, a flat `Float32Array`). sqlite-vec's `vec0` also scans without an index; doing
  it in JS avoids a native pre-1.0 extension in every platform build. 10,000 × 768 dimensions
  take a few milliseconds (budget test in `packages/ai`).
- **One provider per instance, set by the admin** (Settings → AI): provider, address, key
  (stored like backup secrets, never returned), embedding and chat model, features. Private
  network addresses are allowed for this address only, because Ollama usually runs on the local
  network; every other fetch keeps the SSRF protection. Each person can switch features off for
  themselves (`aiSemanticSearch`, `aiTagSuggestions` in their settings). `AI_DISABLED=true`
  turns everything off and hides the UI (`GET /ai/status` → `disabledByServer`).
- **Index**: a job `ai-index` embeds new, changed and outdated bookmarks in batches of 32 (text:
  title, description, tags, site, note, start of the archived reader text, at most 4,000
  characters). Candidates are found in SQL (no embedding, other model, bookmark or reader text
  newer than the embedding); a text hash skips the model call when nothing relevant changed. It
  runs after saving settings, after bookmark edits and on the 5-minute timer. Provider errors
  fail the run and it is retried.
- **Hybrid search**: searches with words fuse the top 200 keyword matches with up to 20 matches
  by meaning (cosine ≥ 0.2 and within 0.1 of the best) by reciprocal rank fusion (k = 60).
  Filters and excluded words restrict both. Further keyword matches follow in keyword order.
  The response marks results found by meaning only (`semanticIds`). Query embeddings are cached;
  if the model server does not answer within 5 s, the search falls back to keywords silently.
- **Find similar**: `GET /bookmarks?similarTo=<id>` (and "Similar" in the web app) lists up to
  100 bookmarks closest to that bookmark's embedding.

## Consequences

- Without a configured model server nothing changes; no request ever leaves the server.
- Memory: about 3 KB per bookmark at 768 dimensions while a person searches (rebuilt after
  index changes).
- Semantic search depends on the model; the thresholds are deliberately conservative.
- Tag suggestions (next stage) reuse the provider settings and the chat model.
