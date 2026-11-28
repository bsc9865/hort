# 0052 – Obsidian / Markdown folder export

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: Obsidian/Markdown export per bookmark with highlights. The existing Markdown
export is one file for reading; note apps want one file per item.

## Decision

- New export format `obsidian`: a ZIP (`hort-YYYY-MM-DD/…`) with one Markdown note per
  bookmark (trash left out). Front matter in YAML (`title`, `url`, `tags`, `collections`,
  `created`, `status`, `read`, `pinned`, `hort-id`), then the title, the link, the description,
  the note (`## Note`) and the highlights (`## Highlights`, quoted, with their notes, in text
  order). Headings follow the account language.
- Folders follow the first collection of a bookmark (lowest sort order); others sit at the top.
  File names drop characters that are unsafe on Windows/macOS/Linux or special in Obsidian links
  (`\ / : * ? " < > | # ^ [ ]`), at most 120 characters; equal names (case-insensitive) get
  ` (2)`, ` (3)` …
- Tags become Obsidian tags (spaces → `-`, only letters, digits, `_`, `-`, `/`).
- The ZIP is built in memory with `node:zlib` (`zipInMemory` next to the streaming backup
  writer), no new dependency. Exports are text and small compared to the 4 GiB ZIP limit.

## Consequences

- One-way: re-importing the vault is not supported (the JSON export is the backup format).
