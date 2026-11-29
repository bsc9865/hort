# Translating Hort

Hort's interface exists in English and German. More languages come from the community through
[Weblate](https://weblate.org) – a free, open-source translation platform – so translators work
in the browser and never have to touch Git.

## Where the texts are

All texts of the web app and the browser extension are in one catalog per language:

```
packages/i18n/src/locales/en.json   ← source (reference) language
packages/i18n/src/locales/de.json
```

Nested JSON with i18next syntax: `{{name}}` is a placeholder and must stay as it is; keys ending
in `_one` / `_other` (and `_few`, `_many` … in languages that need them) are plural forms.

## Setting up the Weblate project (maintainer, once)

1. Apply for free hosting for libre projects on Hosted Weblate (or use a self-hosted Weblate).
2. Create a component with:

   | Setting                | Value                                     |
   | ---------------------- | ----------------------------------------- |
   | Version control        | Git (GitHub pull requests)                |
   | File format            | **i18next JSON file v4**                  |
   | File mask              | `packages/i18n/src/locales/*.json`        |
   | Monolingual base file  | `packages/i18n/src/locales/en.json`       |
   | Template for new files | `packages/i18n/src/locales/en.json`       |
   | Source language        | English                                   |
   | Push branch            | `weblate` (Weblate opens pull requests)   |
   | Checks                 | keep "Placeholders" and "Plurals" enabled |

3. Add Weblate's GitHub webhook so new strings appear there right after a push.

Weblate's pull requests run through CI like any other change: the catalog test
(`packages/i18n/src/catalog.test.ts`) checks that German and English stay complete, placeholders
match and no text is empty.

## Shipping a new language

A language is switched on in code once it is mostly translated (about 90 %); missing texts fall
back to English.

1. `packages/shared/src/locale.ts`: add the code to `SUPPORTED_LOCALES` (e.g. `'fr'`).
2. `packages/i18n/src/index.ts`: import the catalog and add it to `resources`.
3. Add the language's own name under `language` in every catalog (e.g. `"fr": "Français"`).
4. Run `pnpm test` – the catalog test then also covers the new language.

## Writing new texts (developers)

Never hard-code user-facing text: add the key to `en.json` **and** `de.json` in the same change.
Write short, plain sentences, avoid jargon, and keep placeholders as whole words so translators
can move them.
