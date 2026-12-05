#!/bin/sh
# Builds the iPhone app for TestFlight and opens the archive in Xcode's Organizer, where
# "Distribute App → App Store Connect" uploads it (ADR 0087, docs/releasing.md).
# Needs a Mac with Xcode signed in to the developer account.
set -eu
cd "$(dirname "$0")/../apps/desktop"

# Every upload needs a new build number; the share extension must carry the same one.
build=$(date +%y%m%d.%H%M)
work=$(mktemp -d)
plist=src-tauri/gen/apple/ShareExtension/Info.plist
archive=src-tauri/gen/apple/build/hort-desktop_iOS.xcarchive
cp "$plist" "$work/share.plist"
trap 'cp "$work/share.plist" "$plist"; git checkout -q -- src-tauri/gen/apple/hort-desktop_iOS/Info.plist || true; rm -rf "$work"' EXIT
printf '{"bundle":{"iOS":{"bundleVersion":"%s"}}}\n' "$build" > "$work/build.json"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $build" "$plist"

# Tauri's own export step cannot use the Xcode account from a terminal; the archive is ready
# before it, so a failure there is expected and checked below instead.
pnpm exec tauri ios build --export-method app-store-connect --config "$work/build.json" || true
built=$(/usr/libexec/PlistBuddy -c 'Print :ApplicationProperties:CFBundleVersion' "$archive/Info.plist" 2>/dev/null || true)
if [ "$built" != "$build" ]; then
  echo "The archive was not built (expected build $build, found '$built')." >&2
  exit 1
fi
echo "Built $(node -p "require('./package.json').version") ($build). Opening it in Xcode's Organizer …"
open "$archive"
