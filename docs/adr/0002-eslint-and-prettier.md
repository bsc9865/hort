# 0002 – ESLint + Prettier instead of Biome

- Status: accepted
- Date: 2026-11-25

## Context

The stack allowed either ESLint + Prettier or Biome. Biome is faster and a single tool, but
it lacks type-aware lint rules and has no equivalent of `eslint-plugin-jsx-a11y`.

## Decision

Use **ESLint** (flat config) with `typescript-eslint` `strictTypeChecked` + `stylisticTypeChecked`,
`eslint-plugin-jsx-a11y` (strict) for `.tsx` files, and **Prettier** for formatting
(`eslint-config-prettier` disables conflicting rules). Lint runs with `--max-warnings 0`.

## Consequences

- Type-aware rules (e.g. `no-floating-promises`, `no-unsafe-*`) catch real bugs.
- Accessibility rules support the WCAG 2.2 AA goal from the first component on.
- Version constraints: `typescript-eslint` currently supports TypeScript `< 6.1` and
  `eslint-plugin-jsx-a11y` supports ESLint `<= 9`, so TypeScript is pinned to `~6.0` and
  ESLint to `^9`. Revisit when those plugins support TypeScript 7 / ESLint 10.
