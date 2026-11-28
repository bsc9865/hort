# Rules

Rules automate what you would otherwise do by hand: _when_ a bookmark matches a search, _then_
apply actions. Open **Library → Rules** (or "Open rules" in the command palette).

| Example                               | Condition                       | Actions                     | When         |
| ------------------------------------- | ------------------------------- | --------------------------- | ------------ |
| Tag code links                        | `site:github.com -tag:code`     | Add tags `code`             | On save      |
| Issues into a collection              | `url:*/issues/*`                | Move to collection "Issues" | On save      |
| Clean up what you never read          | `is:unread before:30d`          | Move to the catalog         | Daily        |
| Keep a copy of everything from a site | `site:example.org -is:archived` | Archive the page            | On save      |
| Recipes into the cockpit              | `tag:recipe`                    | Add to cockpit group        | Run now once |

- **Condition**: the [search syntax](search.md), with a live preview of what matches now. The
  trash is never matched.
- **On save**: new bookmarks, once their title and description are loaded. Imports are left
  alone; use **Run now** to apply a rule to them.
- **Daily**: once a day over the whole library, starting one day after you switch it on.
- **Run now**: applies the rule to the whole library at once, also when it is paused.
- Rules only change what is not already so. Daily and manual runs can be undone for 30 days
  (the **Undo** button after "Run now", or `POST /api/bookmarks/bulk/{operationId}/undo`).
- API: `/api/rules` (see the API reference). Rules are part of the JSON export.

Background: [ADR 0045](adr/0045-rule-engine.md).
