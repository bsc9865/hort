#!/bin/sh
# Builds Hort's Safari web extension as an app extension (HortSafari.appex) for the macOS
# desktop app, which carries it in Contents/PlugIns (ADR 0099). Runs before Tauri bundles the
# app (tauri.macos.conf.json); does nothing on other systems.
#
# Signing: with APPLE_SIGNING_IDENTITY set (release builds, the certificate must be in a
# keychain), the extension is signed with it for notarization; otherwise ad hoc (local builds –
# Safari then needs "Allow unsigned extensions" in its Developer settings).
set -eu
[ "$(uname -s)" = Darwin ] || exit 0

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
out="$here/build/HortSafari.appex"
version=$(node -p "require('$repo/apps/desktop/package.json').version")

# The web extension, built for Safari.
pnpm --filter @hort/extension build:safari > /dev/null
web="$repo/apps/extension/.output/safari-mv3"
[ -f "$web/manifest.json" ] || { echo "Safari build of the extension missing" >&2; exit 1; }

rm -rf "$out"
mkdir -p "$out/Contents/MacOS" "$out/Contents/Resources"

# The native part: a universal binary that starts as an app extension (NSExtensionMain).
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for arch in arm64 x86_64; do
  xcrun swiftc -module-name HortSafari -parse-as-library -O \
    -target "$arch-apple-macos11.0" -application-extension \
    -Xlinker -e -Xlinker _NSExtensionMain -framework SafariServices \
    -o "$tmp/HortSafari-$arch" "$here/SafariWebExtensionHandler.swift"
done
lipo -create -output "$out/Contents/MacOS/HortSafari" "$tmp/HortSafari-arm64" "$tmp/HortSafari-x86_64"

sed "s/__VERSION__/$version/g" "$here/Info.plist" > "$out/Contents/Info.plist"
cp -R "$web/." "$out/Contents/Resources/"

identity=${APPLE_SIGNING_IDENTITY:--}
if [ "$identity" = - ]; then
  codesign --force --sign - --entitlements "$here/entitlements.plist" "$out"
else
  codesign --force --sign "$identity" --options runtime --timestamp \
    --entitlements "$here/entitlements.plist" "$out"
fi
codesign --verify --strict "$out"
echo "Built $out ($version)"
