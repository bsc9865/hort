# 0084 – Signing and notarizing the macOS app

- Status: accepted
- Date: 2026-12-03
- Amends [ADR 0083](0083-desktop-app.md) ("unsigned for now")

## Context

The desktop app's first builds were signed ad hoc only: macOS refuses to open them from a
download ("damaged" or "unidentified developer") until the user removes the quarantine mark or
opens them with a right-click. The maintainer now has an Apple Developer Program membership.

## Decision

- The release builds the universal macOS app with the maintainer's **Developer ID Application**
  certificate and has Apple **notarize** it (Tauri CLI: `APPLE_CERTIFICATE`,
  `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`; notarization with an **App Store
  Connect API key** – `APPLE_API_KEY`, `APPLE_API_ISSUER`, key file – rather than an Apple ID
  with an app-specific password: a team key can be revoked on its own and has only Developer
  access). The disk image is notarized and stapled as well, so it opens without a network check.
- After building, the workflow runs Gatekeeper's own checks (`codesign --verify --strict`,
  `spctl --assess`, `stapler validate`); a release never ships a Mac app that would be refused.
- The secrets live as GitHub repository secrets; the `.p8` key is written to the runner's
  temporary folder only for the build and removed afterwards. All six or none: with none the
  app is signed ad hoc as before (forks, builds without a membership); with only some the build
  fails instead of silently shipping an unsigned app.
- The desktop build is its own workflow (`desktop.yml`), called by the release and startable by
  hand to try the signing without a release.
- Windows and Linux stay unsigned (a Windows code-signing certificate is a separate purchase).

## Consequences

- Mac users install Hort like any other downloaded app; the user guide no longer needs the
  right-click step for macOS.
- The certificate expires after five years; renewing means repeating the export and updating
  two secrets (docs/releasing.md).
- Auto-update (Tauri updater) would need its own update-signing key; not part of this step.
