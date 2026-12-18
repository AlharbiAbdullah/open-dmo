# Changelog

## [Unreleased]

## [0.3.1] - 2026-07-18

The open-dmo desktop app (`packages/desktop`).

## [0.3.0] - 2026-07-18

### Added

- One install = CLI + app: `build-binaries.sh` stages the AppImage (and its icon) into the release payload, `install.sh` wires a launcher menu entry when the payload carries it, and the new `opendmo app` CLI verb opens the installed app. A payload built without the app stays CLI-only with teaching errors. The installer follows the .deb model: the AppImage is unpacked once into `~/.local/share/opendmo/app/` (no libfuse2 dependency, faster starts) and on distros that restrict the unprivileged Chromium sandbox (Ubuntu 24.04+) one sudo prompt marks the sandbox helper root-owned; declining keeps the app working with the sandbox disabled and prints the upgrade line. Launch policy lives in one generated `open-dmo-app` script used by both the menu entry and `opendmo app` (raw AppImage runs keep the `--appimage-extract-and-run` fallback).
- The open-dmo desktop app: an Electron shell on the employee machine hosting the office GUI (chat with Ask/Act approval cards and real write diffs, Board, deliverables + signing, activity, office directory; Arabic-first RTL). The main process reads and writes the employee's own `~/.open-dmo` through the engine's modules and runs agent sessions as local `--mode rpc` engine children — the app and the TUI share one office and one session store. Native notifications for approvals with click-to-focus; window state persistence; a pid ledger + startup orphan sweep so an app crash never leaks engine children; build-only CSP (the packaged renderer makes zero network requests). Linux x64 AppImage via `npm run -w packages/desktop dist`.
