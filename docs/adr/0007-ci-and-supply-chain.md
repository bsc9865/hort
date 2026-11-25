# 0007 – CI and dependency supply chain

- Status: accepted
- Date: 2026-11-25

## Context

Every push must prove that the project still lints, type-checks, passes unit and E2E tests
and builds a working Docker image. Dependencies (npm packages and GitHub Actions) are a
supply-chain risk: compromised releases are usually detected within hours.

## Decision

- **GitHub Actions workflow `ci.yml`** with three parallel jobs:
  1. `check` – format, lint, typecheck, unit tests, build, generated files up to date
     (`docs/openapi.json`, API client types, route tree), and no `minimumReleaseAgeExclude`.
  2. `e2e` – Playwright (Chromium) against a fresh build; report and traces uploaded on failure.
  3. `docker` – builds the image (GitHub Actions cache) and smoke-tests it with the same
     hardening flags as the compose file until the healthcheck reports `healthy`.
- **Actions are pinned to full commit SHAs** (with the tag as comment). Dependabot updates
  only GitHub Actions, weekly and grouped.
- **npm packages:** pnpm's `minimumReleaseAge` policy rejects releases younger than about
  one day. Exclusions in `pnpm-workspace.yaml` are forbidden (CI fails). When adding or
  updating a package, pick a version older than one day (`npm view <pkg> time`). npm
  updates are done deliberately, not by bot.
- Workflow token permissions are read-only (`contents: read`).

## Consequences

- Fresh releases (including urgent fixes) arrive with a delay of about a day.
- Contributors need no secrets to run CI; forks get the same checks.
