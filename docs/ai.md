# Optional AI

AI in Hort is **optional, off by default and local-first** (ADR 0047). Nothing is sent to any
service until an administrator connects a model server, and then only to that server.

## Set up

1. Run a model server. Recommended: [Ollama](https://ollama.com) next to Hort, e.g. in the same
   `docker-compose.yml`:

   ```yaml
   services:
     ollama:
       image: ollama/ollama
       volumes:
         - ollama:/root/.ollama
       restart: unless-stopped
   volumes:
     ollama:
   ```

   and pull an embedding model once: `docker compose exec ollama ollama pull nomic-embed-text`.

   Any **OpenAI-compatible** API works too (OpenAI, LocalAI, LM Studio, vLLM, …) with your own
   key.

2. In Hort, as administrator: **Settings → AI (for everyone on this instance)**.
   - **Provider**: Ollama or OpenAI-compatible.
   - **Address**: `http://ollama:11434` for the compose example above; for OpenAI-compatible
     APIs the base URL including the version path, e.g. `https://api.openai.com/v1`. Addresses
     in the local network are allowed here (only here – everything else Hort fetches stays
     protected against server-side request forgery).
   - **API key**: if the server needs one. It is stored in the database and never shown again.
   - **Embedding model**: e.g. `nomic-embed-text` (Ollama) or `text-embedding-3-small`.
   - **Test connection**, then **Switch AI on** and save.

Each person can turn the features off for themselves under **Settings → AI features**.
`AI_DISABLED=true` in the environment switches AI off for good and removes all AI interface.

## Semantic search and "Similar"

Once switched on, Hort indexes every bookmark in the background (title, description, tags,
note, site and the start of the archived page text); the settings page shows the progress. New
and changed bookmarks follow within minutes.

- **Search** combines keyword matches with matches by meaning (reciprocal rank fusion). Results
  found by meaning only are marked "by meaning". Filters such as `tag:` or `-site:` apply to
  both. If the model server is unreachable, the search simply works by keywords.
- **Similar** on any bookmark lists the bookmarks closest in meaning.
- Changing the embedding model re-indexes everything.

Vectors are stored in the Hort database and compared in memory – no extra service; 10,000
bookmarks take a few milliseconds.

## Tag suggestions

Switch on "Tag suggestions" (it needs a chat model, e.g. `ollama pull llama3.2`). Every new
bookmark you save – not imported ones – is then shown to the chat model once its title and
description are loaded, and the model suggests up to five tags. It sees your existing tags,
most used first, and prefers them, so your vocabulary grows with what you accept.

- Suggestions appear under the bookmark in the list ("Suggested: +#recipes ×"). Accept one or
  all, or reject one; nothing is tagged until you accept.
- A rejected suggestion is never suggested again for that bookmark.
- In the edit dialog, "Suggest tags" asks the model again, also for older bookmarks; click a
  suggestion to add it to the form.
- Suggestions are not tags: they do not appear in the tag list, in `tag:` filters, in shares or
  in the export until accepted. Accepted tags are marked `origin: "ai"` in the JSON export.

Small local models answer in a few seconds on a modern CPU; Hort waits up to two minutes.

## Summaries and "Ask your library"

Both use the chat model and are switched on by the admin (Settings → AI); each person can turn
them off for themselves.

- **Summarize** appears on archived bookmarks. The model reads the archived page text and writes
  3–5 sentences in your language; the summary is stored with the bookmark (and in the export).
- **Library → Ask** answers questions from your own bookmarks only and cites them as [1], [2] …
  with links. It looks for matching bookmarks by meaning (if semantic search is on) and by the
  words of your question. Follow-up questions keep the conversation.

## Sort into collections

With **Sort into collections** switched on, Library → Tidy up asks the chat model where bookmarks
without a collection belong – an existing collection or a new one. You tick what to apply; it can
be undone. The model sees titles, sites and tags of up to 60 such bookmarks and your collection
names.

## Privacy

What goes to the model server: the texts listed above for indexing, the words you search
for, and – for tag suggestions – a bookmark's title, address, description, note, the start of
its archived text and the names of your most used tags; for a summary, the archived page text;
for a question, the question and excerpts of the matching bookmarks. Nothing else, and nothing to Hort's
developers or third parties. With Ollama on your own machine, nothing leaves it.
