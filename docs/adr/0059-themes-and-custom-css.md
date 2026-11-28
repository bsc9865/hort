# 0059 – Themes and custom CSS

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 4: themes and custom CSS. Constraints: WCAG 2.2 AA, and the strict Content
Security Policy (styles only from the own origin, no inline `<style>`).

## Decision

- **Accent colors and contrast per device:** five accents (amber – the default –, blue, green,
  purple, rose) and "more contrast" (darker secondary text and borders; lighter in dark mode).
  They are CSS custom properties keyed on `data-accent` / `data-contrast` on `<html>`, each pair
  checked for AA in light and dark mode, stored in local storage like light/dark and applied by
  `theme-init.js` before the first paint.
- **Custom CSS per account:** the setting `customCss` (up to 20,000 characters) is served at
  `GET /api/settings/custom.css` as `text/css` and loaded as a same-origin stylesheet with a
  content hash in the URL. The CSP stays as it is: custom CSS cannot load images, fonts or
  other stylesheets from third parties (`img-src`, `font-src`, `style-src 'self'`), so it cannot
  be used to track or leak data. `?nocss` in the address skips it, in case it broke the page.
- Custom CSS is part of the account settings and therefore of the JSON export.

## Consequences

- Full theme packs (different layouts or fonts) are left to custom CSS; the design tokens in
  `styles.css` are the stable hooks (`--bg`, `--surface`, `--fg`, `--muted`, `--border`,
  `--accent`, `--accent-fg`, …).
