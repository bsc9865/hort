# Contributing to Hort

Thanks for your interest! Hort is a community project – contributions of all kinds are
welcome: bug reports, ideas, translations, documentation and code.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs and ideas:** open an issue using the templates. For larger changes, please discuss
  the idea in an issue first.
- **Scope:** [`docs/ROADMAP.md`](docs/ROADMAP.md) is the source of truth for planned features.
- **Principles:** read the non-negotiable principles in the [README](README.md#principles) –
  no telemetry, no third-party requests from the browser, data stays exportable, AI optional.

## Setup

```sh
corepack enable          # provides the pinned pnpm version
pnpm install
pnpm dev                 # http://localhost:5173 (API on :3000)
```

Node.js 24 LTS is required (`.nvmrc`).

## Workflow

1. Create a branch from `main`.
2. Work in small, reviewable steps: shared types (`packages/shared`) → database/migration
   (`packages/db`) → API + tests (`apps/server`) → UI + tests (`apps/web`).
3. Before pushing, run:
   ```sh
   pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e
   ```
4. Commit with [Conventional Commits](https://www.conventionalcommits.org/):
   `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`, `ci:` – one logical change per commit.
5. Open a pull request and fill in the template.

### Definition of done

- Works via API **and** UI; new endpoints are described with Zod schemas (OpenAPI is
  generated from them – run `pnpm generate:api` and commit the result).
- Unit/integration tests for logic, an E2E test for user-facing flows.
- All user-facing strings in **German and English** (`packages/i18n`), no hard-coded text.
- Keyboard accessible, no axe violations, no console errors, no new lint warnings.
- Export/import keeps round-tripping (once available) and performance budgets pass.
- Notable decisions are recorded as an ADR in [`docs/adr/`](docs/adr/).

### Code style

- Strict TypeScript; `any` only with a comment explaining why.
- Validate every external input with Zod; scope every database query by user.
- Pure functions for domain logic, side effects at the edges.
- No silent `catch` blocks – errors are typed and shown to users translated.

### Database changes

Edit `packages/db/src/schema.ts`, then run `pnpm db:generate --name=<short_name>` and commit
the generated migration. Never edit migrations that were already released.

### Dependencies

- Do not add runtime dependencies without discussing them in an issue first.
- pnpm enforces a **minimum release age** (about one day) as supply-chain protection. Pick a
  version older than that (`npm view <pkg> time`) and never add `minimumReleaseAgeExclude`
  entries – CI rejects them.

## Translations

UI strings live in `packages/i18n/src/locales/{en,de}.json`. English is the reference; a test
ensures every language has exactly the same keys and placeholders.

## Security issues

Please do **not** open public issues for vulnerabilities – see [SECURITY.md](SECURITY.md).

## Translations

Help translate Hort into your language: see [docs/translating.md](docs/translating.md).
