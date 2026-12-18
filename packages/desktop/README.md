# opendmo-desktop

The open-dmo desktop app: an Electron shell on the employee machine hosting the
office renderer. It shares `~/.open-dmo` (and the engine session store) with the
TUI; the hub stays a git remote.

## Dev setup

The repo installs with `npm install --ignore-scripts`, which deliberately skips
Electron's postinstall (it downloads the Electron runtime). Fetch it once,
explicitly:

```bash
npm install --ignore-scripts
npm rebuild electron        # the ONE sanctioned lifecycle-script exception
```

Without the rebuild, `electron .` fails with a missing-binary error.

Running against a real engine needs a fresh coding-agent build first
(a stale `dist/` silently runs old engine code):

```bash
npm run build -w packages/coding-agent
```

## Scripts

- `npm run -w packages/desktop dev` — build main+preload, launch the shell.
- `npm run -w packages/desktop build` — bundle main+preload to `dist/`.

## Packaging

electron-builder downloads its Linux packaging tools on first run: the build
machine needs network once. The air-gap constraint binds the app runtime,
never the build machine.
