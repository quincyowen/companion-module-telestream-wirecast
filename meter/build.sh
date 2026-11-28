#!/bin/bash
# Builds bridge/WirecastMeter.app (universal: Apple silicon + Intel, macOS 14.2+) from WirecastMeter.swift.
# Needs the Xcode command line tools on the build Mac only; the finished app runs on any Mac with Wirecast.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
APP="$DIR/../bridge/WirecastMeter.app"
TMP="$(mktemp -d)"
for arch in arm64 x86_64; do
	swiftc -O -target "$arch-apple-macos14.2" "$DIR/WirecastMeter.swift" -o "$TMP/WirecastMeter-$arch"
done
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
lipo -create "$TMP/WirecastMeter-arm64" "$TMP/WirecastMeter-x86_64" -output "$APP/Contents/MacOS/WirecastMeter"
cp "$DIR/Info.plist" "$APP/Contents/Info.plist"
codesign --force --sign - "$APP"
rm -rf "$TMP"
echo "Built $APP"
