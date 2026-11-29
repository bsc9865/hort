# 0073 – Community translations with Weblate

- Status: accepted
- Date: 2026-11-29

## Context

Roadmap phase 4: more UI languages through a community translation platform. German and English
are maintained with every change; other languages need translators who should not need Git.

## Decision

- **Weblate**, because it is open source itself (fits principle 1), offers free hosting for libre
  projects and can be self-hosted. Crowdin and Transifex are proprietary.
- It works on the existing catalogs directly (`packages/i18n/src/locales/*.json`, format
  "i18next JSON v4", English as base) and contributes through pull requests, so CI checks every
  translation. No change to the build or the runtime.
- A language is enabled in code (three small edits, see docs/translating.md) once it is about
  90 % translated; i18next falls back to English for the rest. German and English stay complete
  (enforced by the catalog test).

## Consequences

- The maintainer registers the project on Hosted Weblate and connects the repository once.
- Until then, translators can send pull requests against the JSON files; the guide covers both.
