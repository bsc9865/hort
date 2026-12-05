# 0088 – Design system: warm paper, petrol and amber

- Status: accepted
- Date: 2026-12-05
- Builds on [ADR 0059](0059-themes-and-custom-css.md) (accent colors, contrast)

## Context

The maintainer wants Hort to look friendlier and more modern. A design proposal with tokens,
four screens and a component inventory is in [docs/DESIGN.md](../DESIGN.md) and
`docs/design/*.dc.html` (reference only, not runnable).

## Decision

- **Tokens in one place** (`apps/web/src/styles.css`): warm paper background, white surfaces, a
  muted surface for segments and chips, petrol (`--accent`) for actions and active states with
  a soft tint and ink for active navigation, amber for rediscovering and marked text, violet for
  AI suggestions, coral for warnings, blue for information. Components use Tailwind colors bound
  to these tokens, so a change of the tokens changes every screen at once.
- **Dark mode** is derived from the same roles (the proposal has none): warm near-black
  surfaces, a lighter petrol on dark, tinted backgrounds with light ink.
- **Accessibility first**: all text pairs meet WCAG 2.2 AA (checked by the axe tests). The
  proposal's very light border stays for cards; form fields get `--border-field` (≥ 3:1).
  "More contrast" darkens text and borders further.
- **Accent colors** stay selectable (ADR 0059); petrol is the new default, the former default
  amber remains as an option. Each accent brings its soft tint and ink.
- **Type**: Inter for text, Bricolage Grotesque for headings and the logo, Literata for the
  reader's serif option – self-hosted from the Fontsource packages (no requests to Google).
- **Shapes**: fields and buttons 12 px, cards 20 px, chips and pills fully rounded; buttons and
  icon buttons at least 44 px high.
- **Header**: logo, navigation pills, the search field, "Commands", "Add bookmark" and an
  account menu (who is signed in, settings, sign out).
- **Screens** after the proposal: cockpit (greeting, segmented tabs, cards with favicon tiles,
  a rediscover column with "on this day", tidy-up hints and link checks), library (sidebar card,
  segmented sub-navigation, chips, tinted covers without a preview image), reader (display-face
  title, Literata, 44 px controls), command palette and dialogs. The browser extension shares
  the color tokens and rounding (system font, no font packages).
- Showing how each search hit was found (title, full text, meaning) and a search-mode switcher
  need a server change and follow separately.

## Consequences

- Every screen changes its look at once; layouts follow screen by screen.
- Custom CSS of users that set the old color variables keeps working; the new variables
  (`--accent-soft`, `--surface-muted`, …) are available to it as well.
