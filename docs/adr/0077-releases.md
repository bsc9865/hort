# 0077 – Releases: one version, tag-triggered images and extension packages

- Status: accepted
- Date: 2026-11-29

## Context

Hort had no releases: everyone had to clone the repository and build the image. Self-hosters
expect a versioned image they can pin and update with `docker compose pull`.

## Decision

- **One version for the whole monorepo** (Semantic Versioning), set with
  `scripts/version.mjs`; CI fails if packages differ. A major version means a breaking change to
  the REST API, the JSON export format, or an upgrade with manual steps.
- **`CHANGELOG.md`** in the Keep a Changelog format, written for users (features, not commits).
- **Release workflow on a `v*.*.*` tag**: checks (tag = version, changelog section, lint,
  typecheck, unit tests), multi-arch image (amd64, arm64) with provenance and SBOM to the GitHub
  Container Registry as `x.y.z`, `x.y`, `x` and `latest` (pre-releases only `x.y.z-…`), a smoke
  test of the published image, and a GitHub release with the extension ZIPs. Actions pinned to
  commit SHAs like in CI.
- GHCR because it needs no extra account or secret (the workflow's own token) and sits next to
  the code; Docker Hub can be added later as a second target.
- Store listings for the extension stay manual (maintainer accounts).

## Consequences

- Tagging is a deliberate maintainer step (docs/releasing.md); nothing is published by pushes
  to `main`.
- `docker-compose.yml` keeps `build: .` for development; users switch to the image line.
