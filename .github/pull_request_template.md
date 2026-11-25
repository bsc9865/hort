## What and why

<!-- What does this change and why? Link the issue / roadmap item (e.g. "Closes #12"). -->

## How to test

<!-- Steps for reviewers. -->

## Checklist

- [ ] Works via API and UI; `pnpm generate:api` run if endpoints changed
- [ ] Tests added/updated (unit/integration; E2E for user-facing flows)
- [ ] Strings translated in `de` and `en`
- [ ] Keyboard accessible, no console errors
- [ ] Migration added for schema changes (no edits to released migrations)
- [ ] ADR written for notable decisions; roadmap updated
- [ ] `pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` pass
