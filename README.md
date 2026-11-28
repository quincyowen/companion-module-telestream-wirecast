# companion-module-telestream-wirecast

Bitfocus Companion module for Telestream Wirecast on Mac, built on Wirecast's AppleScript scripting suite through a small local bridge. See [companion/HELP.md](companion/HELP.md).

## Layout

- `bridge/wirecast-bridge.mjs`: dependency-free Node app for the Wirecast Mac. Runs AppleScript and serves a small JSON API (`/state`, `/command`, `/health`). `--mock` simulates Wirecast; `--selftest` read-only checks against the real app.
- `app/`: the **Wirecast Bridge** menu-bar app (Swift) that bundles Node.js, the bridge and the meter helper, starts at login and shows missing permissions. `app/build.sh` builds `release/Wirecast-Bridge-<version>.dmg` (app, Applications shortcut, Read Me, and a window background with the setup steps, drawn by `app/make-assets.swift`), signed with a Developer ID certificate when one is installed and notarized when `NOTARY_PROFILE` is set. It builds in a temporary folder because iCloud-synced folders add file attributes that codesign rejects.
- `meter/`: source for `bridge/WirecastMeter.app`, the helper that taps Wirecast's audio to the default output for level meters. Rebuild with `meter/build.sh` (needs Xcode command line tools).
- `src/`: the Companion module (config, bridge client, actions, feedbacks, variables, presets).
- `test/module.test.mjs`: runs the compiled module against the mock bridge with a fake Companion base.

## Develop

```
npm install
npm run build
npm test            # needs Node 22
npm run package     # produces telestream-wirecast-0.5.0.tgz
```
