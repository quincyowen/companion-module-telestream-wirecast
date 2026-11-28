#!/bin/bash
# Installs the Wirecast Bridge as a login item on the Mac that runs Wirecast.
# Usage:  ./install-launchd.sh [TOKEN]      (TOKEN is only needed if Companion runs on a different machine)
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then echo "Node.js not found. Install it from https://nodejs.org (version 22 or newer) and run this again."; exit 1; fi
# Accessibility permission belongs to the real node file, not a link to it (Homebrew installs a link).
NODE_REAL="$(realpath "$NODE" 2>/dev/null || echo "$NODE")"
# A folder that arrived as a download or AirDrop is quarantined, and macOS would refuse to open WirecastMeter.app.
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null || true
TOKEN="$1"
LABEL="com.quincyowen.wirecast-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/wirecast-bridge.mjs</string></array>
  <key>EnvironmentVariables</key><dict>
    <key>TOKEN</key><string>$TOKEN</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/wirecast-bridge.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/wirecast-bridge.log</string>
</dict></plist>
PLIST
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
echo "Installed. The bridge now starts at login. Log: ~/Library/Logs/wirecast-bridge.log"
if [ -z "$TOKEN" ]; then echo "Listening on this Mac only (127.0.0.1:7390)."; else echo "Listening on the network (port 7390) with your token."; fi
echo
echo "For NDI and transition buttons, allow this file in System Settings > Privacy & Security > Accessibility"
echo "(click +, press Cmd-Shift-G and paste the path):"
echo "  $NODE_REAL"
echo "Then restart the bridge:  launchctl kickstart -k gui/\$(id -u)/$LABEL"
