#!/bin/bash
# Builds release/Wirecast-Bridge-<version>.dmg: the Wirecast Bridge app, an Applications shortcut and a
# Read Me, in a window whose background explains the setup steps.
#
#   app/build.sh                          # signs with your "Developer ID Application" certificate if
#                                         # one is installed, otherwise ad-hoc (fine for this Mac only)
#   NOTARY_PROFILE=wirecast app/build.sh  # also notarizes with Apple (optional; see README)
#
# Optional: SIGN_ID="Developer ID Application: Name (TEAMID)" to pick a certificate.
# Everything is built in a temporary folder: iCloud-synced folders (like Documents) tag files with
# attributes that codesign refuses.
set -euo pipefail

APP_VERSION="1.0.1"
NODE_VERSION="v22.23.3" # pinned Node 22 LTS, bundled inside the app
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HERE="$ROOT/app"
CACHE="$HERE/.cache"
DIST="$ROOT/release"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/wirecast-bridge-build.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
APP="$STAGE/Wirecast Bridge.app"
VOL="Wirecast Bridge"
mkdir -p "$CACHE" "$DIST"

# ---- Node.js (official builds from nodejs.org, checked against their published SHA-256 sums)
fetch_node() {
	local name="node-$NODE_VERSION-darwin-$1"
	if [ ! -x "$CACHE/$name/bin/node" ]; then
		[ -f "$CACHE/SHASUMS256-$NODE_VERSION.txt" ] || curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" -o "$CACHE/SHASUMS256-$NODE_VERSION.txt"
		curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/$name.tar.gz" -o "$CACHE/$name.tar.gz"
		(cd "$CACHE" && grep " $name.tar.gz\$" "SHASUMS256-$NODE_VERSION.txt" | shasum -a 256 -c -)
		tar -xzf "$CACHE/$name.tar.gz" -C "$CACHE"
	fi
}
fetch_node arm64
fetch_node x64

# ---- artwork: app icon and DMG background
swiftc -O "$HERE/make-assets.swift" -o "$STAGE/make-assets"
"$STAGE/make-assets" "$STAGE/assets" >/dev/null

# ---- assemble the app
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers" "$APP/Contents/Resources/bridge"
for arch in arm64 x86_64; do
	swiftc -O -target "$arch-apple-macos14.2" "$HERE/WirecastBridgeApp.swift" -o "$STAGE/WirecastBridge-$arch"
	swiftc -O -target "$arch-apple-macos14.2" "$ROOT/meter/WirecastMeter.swift" -o "$STAGE/WirecastMeter-$arch" 2>/dev/null
done
lipo -create "$STAGE/WirecastBridge-arm64" "$STAGE/WirecastBridge-x86_64" -output "$APP/Contents/MacOS/WirecastBridge"
lipo -create "$STAGE/WirecastMeter-arm64" "$STAGE/WirecastMeter-x86_64" -output "$APP/Contents/Helpers/WirecastMeter"
lipo -create "$CACHE/node-$NODE_VERSION-darwin-arm64/bin/node" "$CACHE/node-$NODE_VERSION-darwin-x64/bin/node" -output "$APP/Contents/Helpers/node"
cp "$ROOT/bridge/wirecast-bridge.mjs" "$APP/Contents/Resources/bridge/"
cp "$CACHE/node-$NODE_VERSION-darwin-arm64/LICENSE" "$APP/Contents/Resources/node-LICENSE.txt"
iconutil -c icns "$STAGE/assets/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"
BUILD="$(date +%Y%m%d%H%M)"
sed -e "s/__VERSION__/$APP_VERSION/" -e "s/__BUILD__/$BUILD/" "$HERE/Info.plist" >"$APP/Contents/Info.plist"

# ---- sign (inside out: helpers first, then the app)
xattr -cr "$APP"
SIGN_ID="${SIGN_ID:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)}"
if [ -n "$SIGN_ID" ]; then
	echo "Signing with: $SIGN_ID"
	SIGN=(codesign --force --timestamp --options runtime --sign "$SIGN_ID")
	"${SIGN[@]}" --entitlements "$HERE/node.entitlements" "$APP/Contents/Helpers/node"
	"${SIGN[@]}" "$APP/Contents/Helpers/WirecastMeter"
	"${SIGN[@]}" --entitlements "$HERE/app.entitlements" "$APP"
else
	echo "No Developer ID Application certificate found: signing ad-hoc (works on this Mac only)."
	codesign --force --sign - "$APP/Contents/Helpers/node"
	codesign --force --sign - "$APP/Contents/Helpers/WirecastMeter"
	codesign --force --sign - "$APP"
fi
codesign --verify --strict --deep "$APP"

# ---- the DMG: app, Applications shortcut, Read Me, and the instructions as the window background
SRC="$STAGE/dmg"
mkdir -p "$SRC/.background"
ditto "$APP" "$SRC/Wirecast Bridge.app"
ln -s /Applications "$SRC/Applications"
cp "$HERE/Read Me.txt" "$SRC/Read Me.txt"
tiffutil -cathidpicheck "$STAGE/assets/dmg-background.png" "$STAGE/assets/dmg-background@2x.png" -out "$SRC/.background/background.tiff" >/dev/null

RW="$STAGE/rw.dmg"
hdiutil create -quiet -volname "$VOL" -srcfolder "$SRC" -fs HFS+ -format UDRW -ov "$RW"
MNT="$(hdiutil attach -readwrite -noverify -noautoopen "$RW" | sed -n 's/.*\(\/Volumes\/.*\)$/\1/p' | tail -1)"

# Lay out the window with Finder (positions match the arrow and steps drawn on the background).
# The disk is addressed by its mount point, not its name: Finder can remember an older disk with the
# same name and then fails to find the new one.
osascript <<OSA
tell application "Finder"
	set d to folder (POSIX file "$MNT" as alias)
	open d
	set w to container window of d
	set current view of w to icon view
	set toolbar visible of w to false
	set statusbar visible of w to false
	set the bounds of w to {160, 120, 880, 668}
	set opts to the icon view options of w
	set arrangement of opts to not arranged
	set icon size of opts to 100
	set text size of opts to 12
	set background picture of opts to file ".background:background.tiff" of d
	set position of item "Wirecast Bridge.app" of d to {190, 150}
	set position of item "Applications" of d to {530, 150}
	set position of item "Read Me.txt" of d to {640, 64}
	update d without registering applications
	delay 1
	close w
end tell
OSA
sync
hdiutil detach -quiet "$MNT" || hdiutil detach -quiet "$MNT" -force

DMG="$DIST/Wirecast-Bridge-$APP_VERSION.dmg"
rm -f "$DMG"
hdiutil convert -quiet "$RW" -format UDZO -imagekey zlib-level=9 -o "$STAGE/final.dmg"
[ -n "$SIGN_ID" ] && codesign --force --timestamp --sign "$SIGN_ID" "$STAGE/final.dmg"

# ---- notarize when asked (optional: Apple then lets the app open with no warning on any Mac)
if [ -n "${NOTARY_PROFILE:-}" ]; then
	[ -n "$SIGN_ID" ] || { echo "Notarizing needs a Developer ID Application certificate."; exit 1; }
	xcrun notarytool submit "$STAGE/final.dmg" --keychain-profile "$NOTARY_PROFILE" --wait
	xcrun stapler staple "$STAGE/final.dmg"
fi

cp "$STAGE/final.dmg" "$DMG"
rm -f "$DIST/Wirecast-Bridge-$APP_VERSION.zip"
rm -rf "$DIST/Wirecast Bridge.app"
echo "Built $DMG"
