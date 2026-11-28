# Companion Module: telestream-wirecast

Bitfocus Companion module for Telestream Wirecast on Mac. Wirecast has no network API, so control goes through a local Node bridge (`bridge/wirecast-bridge.mjs`) that runs AppleScript. Also has a Swift menu-bar app in `app/` and a meter helper in `meter/`.

**Read CLAUDE.md first.** It has verified facts and decisions for this module.

## Stack
- TypeScript, `@companion-module/base` ~1.14, Node 22.

## Build / test
- `npm install`, `npm run build`, `npm test` (Node 22), `npm run package` to make the .tgz.

## Rules
- Never put passwords, VPN keys, or NAS logins in code or commits.
- Ask before `git push` or deleting files. Keep changes small and run the tests after each change.
