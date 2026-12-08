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
3. Builds the desktop app (workflow `desktop.yml`, ADR 0083) on macOS, Windows and Linux; the
   macOS app is signed with the Developer ID and notarized when the Apple secrets are set
   (see below), otherwise signed ad hoc. With the updater key (see below) it also builds the
   signed update packages.
4. Creates the GitHub release with the notes from `CHANGELOG.md`, the extension packages
   (Chrome/Edge and Firefox, plain and cockpit-new-tab variant), the desktop packages and
   `latest.json`, the manifest from which installed desktop apps update themselves
   ([ADR 0085](adr/0085-desktop-auto-update.md)). It stops if a platform's signed update package
   is missing.

## Once, before the first release

- The image in the GitHub Container Registry is private at first. To let anyone pull it:
  GitHub → your profile → Packages → `hort` → Package settings → Change visibility → Public.
  (A private repository's image can still be pulled after `docker login ghcr.io`.)
- Signing the macOS app and the desktop updates: see the next sections.
- Publishing the extension in the Chrome Web Store and on addons.mozilla.org is done by hand
  (texts, permission justifications, privacy answers and screenshots: [store-listing.md](store-listing.md))
  with the ZIP files from the release (accounts of the maintainer).

## Signing and notarizing the macOS app

Needs a paid Apple Developer Program membership; only its **Account Holder** can create a
Developer ID certificate ([ADR 0084](adr/0084-macos-signing.md)). Done once; the certificate is
valid for five years.

1. **Certificate signing request**: on the Mac, Keychain Access → Certificate Assistant →
   Request a Certificate From a Certificate Authority → your e-mail address, "Saved to disk".
2. **Certificate**: [developer.apple.com/account](https://developer.apple.com/account) →
   Certificates, IDs & Profiles → Certificates → **+** → **Developer ID Application** (profile
   type G2 Sub-CA) → upload the request → download the `.cer` and double-click it (it lands in
   the login keychain next to its private key).
3. **Export**: Keychain Access → login → My Certificates → right-click
   "Developer ID Application: … (TEAMID)" → Export → `.p12` with a strong password. Then:

   ```sh
   base64 -i DeveloperID.p12 | pbcopy   # the certificate as one line, in the clipboard
   security find-identity -v -p codesigning   # shows the exact identity name
   ```

4. **Notarization key**: [appstoreconnect.apple.com](https://appstoreconnect.apple.com) →
   Users and Access → Integrations → App Store Connect API → Team Keys → **+**, name "Hort
   notarization", access **Developer** → download `AuthKey_<KEYID>.p8` (possible only once).
   Note the **Key ID** and the **Issuer ID** shown above the table.
5. **Repository secrets** (GitHub → Settings → Secrets and variables → Actions → New
   repository secret):

   | Secret                       | Value                                                                             |
   | ---------------------------- | --------------------------------------------------------------------------------- |
   | `APPLE_CERTIFICATE`          | the base64 line from step 3                                                       |
   | `APPLE_CERTIFICATE_PASSWORD` | the export password from step 3                                                   |
   | `APPLE_SIGNING_IDENTITY`     | e.g. `Developer ID Application: Jane Doe (AB12CD34EF)`                            |
   | `APPLE_API_KEY`              | the Key ID from step 4                                                            |
   | `APPLE_API_ISSUER`           | the Issuer ID from step 4                                                         |
   | `APPLE_API_PRIVATE_KEY`      | the whole content of `AuthKey_<KEYID>.p8`, including the `-----BEGIN`/`END` lines |

6. **Try it** without a release: Actions → **Desktop app** → Run workflow. The macOS job ends
   with Gatekeeper's checks (`spctl`, `stapler validate`); the signed `.dmg` is kept as a
   workflow artifact for a week. The first notarizations of a new developer account can take
   longer than the job's hour; Actions → **Notarization status** → Run workflow shows what
   Apple has done with each submission. Once it says `Accepted`, run the desktop workflow
   again.

Then delete the `.p12` and `.p8` files from the Mac's Downloads (the certificate stays in the
keychain). All six secrets or none: with only some of them the release stops with an error;
with none the app is signed ad hoc as before.

## Signing the desktop updates

Installed desktop apps only accept updates signed with the project's update key
([ADR 0085](adr/0085-desktop-auto-update.md)); it is independent of Apple's certificate and
covers all three platforms. Done once:

```sh
pnpm --filter @hort/desktop tauri signer generate -w ~/.tauri/hort-updater.key
gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/hort-updater.key
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
```

The public key (`~/.tauri/hort-updater.key.pub`) goes into
`apps/desktop/src-tauri/tauri.conf.json` under `plugins.updater.pubkey`. Keep the private key
and its password in a password manager as well: without them, installed apps can no longer be
updated, and a new key only reaches people who reinstall by hand.

## iPhone app (TestFlight)

The iPhone app ([ADR 0087](adr/0087-iphone-app.md)) is uploaded from the maintainer's Mac, with
Xcode signed in to the developer account (it creates the distribution certificate and profiles
itself). After a release:

```sh
scripts/ios-testflight.sh
```

It builds the app and the share extension with a new build number (date and time) and opens
the archive in Xcode's Organizer. There: **Distribute App → App Store Connect → Distribute**.
After Apple has processed the build (5–15 minutes) it shows under **TestFlight** in App Store
Connect ("Hort Lesezeichen"); testers get it in the TestFlight app. External testers need a
short beta review of the first build of each version.
