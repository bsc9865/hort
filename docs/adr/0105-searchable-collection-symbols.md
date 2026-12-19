# 0105 – Searchable collection symbols

- Status: accepted
- Date: 2026-12-19

## Context

A collection's symbol (one of the Raindrop.io ideas, ROADMAP phase 4) offered 42 suggested emoji and a field for any other.
People looked for a dog by typing "Hund" – which the field could not do: it takes an emoji, not
a word, and finding one meant knowing the system's emoji picker.

## Decision

- **Every emoji, found by name.** The picker searches about 1,900 emoji by their German and
  English CLDR names and keywords ("Hund", "dog", "Käse" or "kase"); every word must match, names
  starting with the query come first. Without a search it shows the suggestions and a category
  list (Unicode's groups: animals & nature, food & drink, travel, flags …). The field for any
  emoji stays, with the system picker's keys as a hint.
- **Data shipped with the app, no dependency.** `scripts/emoji-data.mjs` builds
  `apps/web/src/emoji/emoji-data.json` from Unicode's `emoji-test.txt` (16.0) and CLDR 49's
  annotations (pinned versions, run once a year). Emoji newer than 15.1 are left out so older
  systems do not show empty boxes; skin-tone variants are left out (the base emoji is there).
  The file (about 70 KB compressed) loads only when a picker opens, and works offline.
- **Flags and keycaps are symbols.** The check for a symbol accepts regional-indicator flags
  (🇮🇹) and keycaps (1️⃣) besides pictographs – still exactly one grapheme.

## Consequences

- Each choice is a radio button with the emoji's name, so screen readers say "dog", not a code.
- New emoji arrive by running the script with newer sources and raising the version limit.
