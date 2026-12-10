# 0099 – The Safari extension, carried by the macOS desktop app

Status: accepted (2026-12-10)

## Context

The browser extension (ADR 0023) exists for Chrome, Edge and Firefox. Safari only loads web
extensions that come inside a Mac app ("containing app") as an app extension. Hort already ships
a signed and notarized macOS desktop app (ADR 0084), and an app signed with a Developer ID may
bring Safari extensions without the App Store.

## Decision

- **Same extension, Safari build:** `wxt build -b safari` (Manifest V3, Safari 16.4+). Safari has
  no `omnibox` and no `bookmarks` API, so the Safari build leaves the address-bar keyword out of
  the manifest and the background script, and the options page offers no bookmark sync
  (`IS_SAFARI`, set by WXT at build time). The new-tab variant is not built for Safari.
- **App extension without an Xcode project:** `apps/desktop/safari/build.sh` compiles the
  required native part – a `SafariWebExtensionHandler` that answers nothing – with `swiftc` for
  arm64 and x86_64 (entry point `NSExtensionMain`), joins them with `lipo`, adds the Info.plist
  (`com.apple.Safari.web-extension`, bundle id `app.hort.desktop.safari`, the app's version) and
  the web extension as resources, and signs the bundle with the sandbox entitlement – with
  `APPLE_SIGNING_IDENTITY` and the hardened runtime for releases, ad hoc otherwise. No generated
  Xcode project to keep in sync, and the build is reproducible in CI.
- **Into the app:** `tauri.macos.conf.json` runs the script as `beforeBundleCommand` and copies
  the result to `Hort.app/Contents/PlugIns/HortSafari.appex`. The release workflow imports the
  signing certificate into a keychain before the build (the extension is signed before Tauri signs
  the app) and checks after notarization that the extension is there, signed and sandboxed.
- Turning it on is up to the person: Safari → Settings → Extensions, after the app was opened
  once. The app does not open Safari's settings by itself.

## Consequences

- Every macOS desktop build needs Xcode's command-line tools (swiftc, lipo, codesign) – the
  release runners have them.
- Locally built apps are signed ad hoc; Safari loads their extension only with "Allow unsigned
  extensions" (documented in docs/extension.md).
- Safari's support of optional host permissions decides how the connection step behaves there;
  it is the same request as in the other browsers.
