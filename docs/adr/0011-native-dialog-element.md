# 0011 – Native `<dialog>` instead of Radix Dialog

- Status: accepted
- Date: 2026-11-25

## Context

The stack lists Radix UI primitives. Radix Dialog locks page scroll via `react-remove-scroll`
→ `react-style-singleton`, which injects inline `<style>` elements. Hort's Content-Security-
Policy (`style-src 'self'`, ADR 0005) blocks inline styles: the scroll lock would break and
every dialog would log a CSP violation (E2E tests fail on console errors). Allowing
`'unsafe-inline'` styles or adding per-request nonces to the static `index.html` would weaken
or complicate the CSP.

## Decision

Modal dialogs use the native `<dialog>` element with `showModal()` (`components/Dialog.tsx`):
the browser provides the focus trap, an inert background, Escape to close and the top layer.
The component adds what browsers do inconsistently: initial focus on the first field (or
`[data-autofocus]`), focus return to the trigger and a scroll lock via a CSS class on `<html>`.

Radix primitives that do not inject styles remain an option for other components.

## Consequences

- No dependency for dialogs; works with the strict CSP.
- Requires a browser with `<dialog>` support (all evergreen browsers since 2022).
