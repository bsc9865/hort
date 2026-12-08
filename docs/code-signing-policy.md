# Code signing policy

Hort's release packages are signed so you can check that they come from this project and were
not changed on the way.

| Platform            | Signed by                                                                                        | Since |
| ------------------- | ------------------------------------------------------------------------------------------------ | ----- |
| macOS desktop app   | Apple Developer ID, notarized by Apple ([ADR 0084](adr/0084-macos-signing.md))                   | 1.1   |
| Windows desktop app | not signed yet (see below)                                                                       | –     |
| Desktop app updates | the project's own minisign key, checked by the app ([ADR 0085](adr/0085-desktop-auto-update.md)) | 1.2   |
| iPhone app          | Apple, through TestFlight ([ADR 0087](adr/0087-iphone-app.md))                                   | 1.5   |

## Windows

The Windows packages are **not signed yet**: an application for free open-source signing with
the SignPath Foundation was declined in December 2026 (the project was too new). Windows
SmartScreen therefore warns on the first start; choose **More info → Run anyway**. The download
can be checked against the release on GitHub, and the app's own updates are signed with the
minisign key above.

When Windows signing is set up, these rules will apply:

- **What is signed**: only files built from this repository's source code by the release
  workflow ([`.github/workflows/release.yml`](../.github/workflows/release.yml)) on
  GitHub-hosted runners: the desktop app (`Hort.exe`), its setup program (`.exe`) and its
  installer package (`.msi`). Nothing built elsewhere and no third-party program is signed.
- **When**: only for tagged releases (`v*`), after the release workflow's checks and tests
  passed, and only after an approver confirms the signing request.

### Team and roles

- **Committers and reviewers**: [bsc9865](https://github.com/bsc9865) (maintainer). Changes from
  anyone else arrive as pull requests and are reviewed by the maintainer before they are merged.
  Some commits are written with an AI coding assistant (marked as co-author in the commit
  message); they are reviewed and committed by the maintainer.
- **Approvers**: [bsc9865](https://github.com/bsc9865).

All team members use multi-factor authentication for GitHub (and for any signing service).

## Privacy

The desktop app transfers no information to other networked systems unless specifically
requested by the user or the person installing or operating it:

- It talks only to the Hort server you enter when you set it up (your own or your
  organization's).
- **Updates**: only if you agree when the app asks on first start, it checks
  `github.com/bsc9865/hort` once a day for a newer version (this sends nothing but the usual request
  data, like your IP address, to GitHub). You can switch this off any time under
  **Settings → Apps & devices → Desktop app → Look for updates automatically**.
- No telemetry, no analytics, no ads.

The Hort server itself only contacts the web pages you save (to fetch titles, previews and
archive copies) and services its administrator sets up (e-mail, AI, single sign-on);
everything else is opt-in. See the [administrator guide](admin-guide.md) and the
[security policy](../SECURITY.md).

## Reporting a problem

If you find a signed file that does not come from this project, or suspect a compromised
release, please report it as described in [SECURITY.md](../SECURITY.md).
