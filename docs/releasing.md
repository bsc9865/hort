# Releasing Hort

One version for the whole repository (server, web app, extension, packages). Releases are
made from `main` by pushing a tag; the `Release` workflow does the rest.

## Steps

1. Make sure CI on `main` is green.
2. Pick the version ([Semantic Versioning](https://semver.org/)): a breaking change to the REST
   API, the JSON export format or an upgrade that needs manual steps means a new major version.
3. Set it everywhere:

   ```sh
   node scripts/version.mjs 1.1.0
   pnpm generate:api   # the OpenAPI spec carries the version
   ```

4. In `CHANGELOG.md`, move the entries from "Unreleased" to a new section
   `## [1.1.0] – YYYY-MM-DD` and update the links at the bottom.
5. Commit (`chore: release 1.1.0`), push, wait for CI, then tag and push the tag:

   ```sh
   git tag -a v1.1.0 -m "Hort 1.1.0"
   git push origin v1.1.0
   ```

A tag with a suffix (`v1.1.0-rc.1`) makes a pre-release: its image gets only its own tag, not
`latest`, `1` or `1.1`.

## What the workflow does

1. Checks that the tag matches every package version and that `CHANGELOG.md` has the section,
   then runs lint, typecheck and unit tests.
2. Builds the Docker image for `linux/amd64` and `linux/arm64` with provenance and SBOM and
   pushes it to `ghcr.io/bsc9865/hort` as `1.1.0`, `1.1`, `1` and `latest`; starts it once and
   checks that `/api/health` reports the new version.
3. Creates the GitHub release with the notes from `CHANGELOG.md` and the extension packages
   (Chrome/Edge and Firefox, plain and cockpit-new-tab variant).

## Once, before the first release

- The image in the GitHub Container Registry is private at first. To let anyone pull it:
  GitHub → your profile → Packages → `hort` → Package settings → Change visibility → Public.
  (A private repository's image can still be pulled after `docker login ghcr.io`.)
- Publishing the extension in the Chrome Web Store and on addons.mozilla.org is done by hand
  with the ZIP files from the release (accounts of the maintainer).
