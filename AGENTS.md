# Development Rules

## Conversational Style

- Keep answers short and concise
- No emojis in commits, issues, PR comments, or code
- No fluff or cheerful filler text (e.g., "Thanks @user" not "Thanks so much @user!")
- Technical prose only, be direct
- When the user asks a question, answer it first before making edits or running implementation commands.
- When responding to user feedback or an analysis, explicitly say whether you agree or disagree before saying what you changed.

## Code Quality

- Read files in full before wide-ranging changes, before editing files you have not fully inspected, and when asked to investigate or audit. Do not rely on search snippets for broad changes.
- No `any` unless absolutely necessary.
- Inline single-line helpers that have only one call site.
- Check node_modules for external API types; don't guess.
- **No inline imports** (`await import()`, `import("pkg").Type`, dynamic type imports). Top-level imports only.
- Never remove or downgrade code to fix type errors from outdated deps; upgrade the dep instead.
- Use only erasable TypeScript syntax (Node strip-only mode) in code checked by the root config (`packages/*/src`, `packages/*/test`, `packages/coding-agent/examples`): no parameter properties, `enum`, `namespace`/`module`, `import =`, `export =`, or other constructs needing JS emit. Use explicit fields with constructor assignments.
- Always ask before removing functionality or code that appears intentional.
- Do not preserve backward compatibility unless the user asks for it.
- Never hardcode key checks (e.g. `matchesKey(keyData, "ctrl+x")`). Add defaults to `DEFAULT_EDITOR_KEYBINDINGS` or `DEFAULT_APP_KEYBINDINGS` so they stay configurable.
- Never modify `packages/ai/src/models.generated.ts` directly; update `packages/ai/scripts/generate-models.ts` instead, then regenerate. Including the resulting `models.generated.ts` diff is always OK, even if regeneration includes unrelated upstream model metadata changes.

## Commands

- After code changes (not docs): `npm run check` (full output, no tail). Fix all errors, warnings, and infos before committing. Does not run tests.
- Never run `npm run build` or `npm test` unless requested by the user.
- Never run the full vitest suite directly: it includes e2e tests that activate when endpoint/auth env vars are present. For all non-e2e tests, run `./scripts/test.sh` from the repo root. Otherwise run specific tests from the package root: `node ../../node_modules/vitest/dist/cli.js --run test/specific.test.ts`.
- If you create or modify a test file, run it and iterate on test or implementation until it passes.
- For `packages/coding-agent/test/suite/`, use `test/suite/harness.ts` + the faux provider. No real provider APIs, keys, or paid tokens.
- Put issue-specific regressions under `packages/coding-agent/test/suite/regressions/` named `<issue-number>-<short-slug>.test.ts`.
- For ad-hoc scripts, `write` them to a temp file (e.g. `/tmp`), run, edit if needed, remove when done. Don't embed multi-line scripts in `bash` commands.
- Never commit unless the user asks.

## Dependency and Install Security

- Treat npm dep and lockfile changes as reviewed code. Direct external deps stay pinned to exact versions.
- Hydrate/update locally with `npm install --ignore-scripts`; clean/CI-style with `npm ci --ignore-scripts`. Don't run lifecycle scripts unless the user asks.
- If dep metadata changes, refresh `package-lock.json` with `npm install --package-lock-only --ignore-scripts`.
- If `packages/coding-agent/npm-shrinkwrap.json` needs regen, run `node scripts/generate-coding-agent-shrinkwrap.mjs` (verify with `--check` or `npm run check`). New deps with lifecycle scripts require review and an explicit allowlist entry in that script; never add one silently.
- Pre-commit blocks lockfile commits unless `PI_ALLOW_LOCKFILE_CHANGE=1`. Don't bypass unless the user wants the lockfile change committed.

## Git

Multiple pi sessions may be running in this cwd at the same time, each modifying different files. Git operations that touch unstaged, staged, or untracked files outside your own changes will stomp on other sessions' work. Follow these rules:

Committing:

- Only commit files YOU changed in THIS session.
- Stage explicit paths (`git add <path1> <path2>`); never `git add -A` / `git add .`.
- Before committing, run `git status` and verify you are only staging your files.
- `packages/ai/src/models.generated.ts` may always be included alongside your files.
- Message format: `{feat,fix,docs}[(ai,tui,agent,coding-agent)]: <commit message> (optionally multiple lines)`. Message is informative and concise.

Never run (destroys other agents' work or bypasses checks):

- `git reset --hard`, `git checkout .`, `git clean -fd`, `git stash`, `git add -A`, `git add .`, `git commit --no-verify`.

If rebase conflicts occur:

- Resolve conflicts only in files you modified.
- If a conflict is in a file you did not modify, abort and ask the user.
- Never force push.

## Issues and PRs

See `CONTRIBUTING.md` for contribution rules and the contributor agreement.

When reviewing PRs:

- Do not run `gh pr checkout`, `git switch`, or otherwise move the worktree to the PR branch unless the user explicitly asks.
- Use `gh pr view`, `gh pr diff`, `gh api`, and local `git show`/`git diff` against fetched refs to inspect PR metadata, commits, and patches without changing branches.
- If you need PR file contents, fetch/read them into temporary files or use `git show <ref>:<path>` without switching branches.

When creating issues:

- Add `pkg:*` labels for affected packages (`pkg:agent`, `pkg:ai`, `pkg:coding-agent`, `pkg:tui`); use all that apply.

When posting issue/PR comments:

- Write the comment to a temp file and post with `gh issue/pr comment --body-file` (never multi-line markdown via `--body`).
- Keep comments concise, technical, in the user's tone.
- End every AI-posted comment with the AI-generated disclaimer line specified by the originating prompt (e.g. `This comment is AI-generated by `/wr``).

When closing issues via commit:

- Include `fixes #<number>` or `closes #<number>` in the message so merging auto-closes the issue. For multiple issues, repeat the keyword per issue (`closes #1, closes #2`); a shared keyword (`closes #1, #2`) only closes the first.

## Testing opendmo Interactive Mode with tmux

Run the TUI in a controlled terminal (from the repo root):

```bash
tmux new-session -d -s opendmo-test -x 80 -y 24
tmux send-keys -t opendmo-test "./scripts/opendmo-test.sh" Enter
sleep 3 && tmux capture-pane -t opendmo-test -p     # capture after startup
tmux send-keys -t opendmo-test "your prompt here" Enter
tmux send-keys -t opendmo-test Escape               # special keys (also C-o for ctrl+o, etc.)
tmux kill-session -t opendmo-test
```

## Changelog

Location: `packages/*/CHANGELOG.md` (one per package).

Sections under `## [Unreleased]`: `### Breaking Changes` (API changes requiring migration), `### Added`, `### Changed`, `### Fixed`, `### Removed`.

Rules:

- All new entries go under `## [Unreleased]`. Read the full section first and append to existing subsections; never duplicate them.
- Released version sections (e.g. `## [0.12.2]`) are immutable; never modify them.

Attribution:

- Internal (from issues): `Fixed foo bar ([#123](https://github.com/AlharbiAbdullah/open-dmo/issues/123))`
- External contributions: `Added feature X ([#456](https://github.com/earendil-works/pi-mono/pull/456) by [@username](https://github.com/username))`

## Releasing

**Lockstep versioning**: all packages share one version; every release updates all together. `patch` = fixes + additions, `minor` = breaking changes. No major releases.

1. **Update CHANGELOGs**: ask the user whether they ran the `/cl` prompt on the latest commit on `main`. If not, they must run `/cl` first to audit and update each package's `[Unreleased]` section before releasing.

2. **Pre-push gates**: there is no separate local-release build (the old `npm run release:local` was removed). Preparation and publishing are separate: step 3 prepares working-tree diffs only (no commit, tag, or push) and runs `npm run check`; review and merge them through a pull request into protected `main`; step 4 tags and pushes the merged commit to trigger CI `build-binaries`; the install-and-run smoke test happens in step 5 against the actual npm tarball before the irreversible publish. Any check or CI failure is a release blocker unless the user explicitly accepts the risk.

3. **Prepare the release on a branch (working tree only)**:
   ```bash
   git switch -c release/v<version>
   npm_config_min_release_age=0 npm run release:patch    # fixes + additions
   npm_config_min_release_age=0 npm run release:minor    # breaking changes
   ```
   Use `npm_config_min_release_age=0` only for the release prep command. The repo's normal npm age gate can otherwise block the release lockfile refresh when the current workspace package version was published recently.

   The script bumps all package versions, updates changelogs, regenerates release artifacts, runs `npm run check`, and stops with uncommitted changes in the working tree. Review `git status`, `git diff`, `package-lock.json`, and `packages/coding-agent/npm-shrinkwrap.json`, then commit explicitly (`PI_ALLOW_LOCKFILE_CHANGE=1 git commit -m "Release v<version>"`) and open a PR into `main`.

4. **Tag the merged release commit to trigger CI**: after the release PR is reviewed and merged into `main`, resolve the PR's exact `mergeCommit` SHA (never tag `origin/main` blindly), verify the version and checks on that SHA, then tag and push it explicitly:
   ```bash
   MERGED_SHA="$(gh pr view <pr-number> -R AlharbiAbdullah/open-dmo --json mergeCommit --jq .mergeCommit.oid)"
   git fetch origin "$MERGED_SHA"
   git show "${MERGED_SHA}:packages/coding-agent/package.json" | grep '"version"'
   git tag v<version> "$MERGED_SHA"
   git push origin v<version>
   ```
   Pushing `v<version>` triggers `.github/workflows/build-binaries.yml`, which builds the Linux payload and publishes it as a GitHub Release backing office-internal payload servers. This workflow does NOT publish to npm; there is no `publish-npm` job. Open a separate follow-up PR prepared with `npm run release:next-cycle` to restore fresh `## [Unreleased]` sections.

5. **Build, smoke test, and publish the npm packages (manual, local, TTY)**: CI does not touch npm. Build the two tarballs from the exact payload CI published in step 4 (so the npm binary is bit-identical to the GitHub Release binary), smoke test them, then publish. `build-npm-packages.mjs` stamps the version from `packages/coding-agent/binaries/linux-x64/package.json`, so the payload MUST be this release's payload or you will silently pack the wrong (stale) version:
   ```bash
   # a. Pull the CI-built payload for this version and verify its checksum
   TMP="$(mktemp -d)"
   gh release download v<version> -R AlharbiAbdullah/open-dmo \
     -p opendmo-linux-x64.tar.gz -p SHA256SUMS --clobber --dir "$TMP"
   ( cd "$TMP" && sha256sum -c <(grep opendmo-linux-x64.tar.gz SHA256SUMS) )

   # b. Unpack into the payload dir (tarball is rooted at opendmo/; binaries/ is gitignored)
   rm -rf packages/coding-agent/binaries/linux-x64
   mkdir -p packages/coding-agent/binaries/linux-x64
   tar xzf "$TMP/opendmo-linux-x64.tar.gz" \
     -C packages/coding-agent/binaries/linux-x64 --strip-components=1

   # c. Pack the two npm tarballs
   node scripts/build-npm-packages.mjs

   # d. Smoke test: install both into a throwaway dir inside an isolated scratch HOME so
   #    startup migrations and provider rendering never touch the caller's live ~/.open-dmo or ~/.pi
   NPMDIR="$PWD/packages/coding-agent/binaries/npm"
   SMOKE_HOME="$(mktemp -d)"
   mkdir -p \
     "$SMOKE_HOME/.config" "$SMOKE_HOME/.local/share" "$SMOKE_HOME/.local/state" "$SMOKE_HOME/.cache" \
     "$SMOKE_HOME/.open-dmo/agent/sessions" "$SMOKE_HOME/.pi/agent/sessions" "$SMOKE_HOME/.npm"
   ( cd "$SMOKE_HOME" && env \
     HOME="$SMOKE_HOME" \
     USERPROFILE="$SMOKE_HOME" \
     XDG_CONFIG_HOME="$SMOKE_HOME/.config" \
     XDG_DATA_HOME="$SMOKE_HOME/.local/share" \
     XDG_STATE_HOME="$SMOKE_HOME/.local/state" \
     XDG_CACHE_HOME="$SMOKE_HOME/.cache" \
     OPENDMO_CODING_AGENT_DIR="$SMOKE_HOME/.open-dmo/agent" \
     OPENDMO_CODING_AGENT_SESSION_DIR="$SMOKE_HOME/.open-dmo/agent/sessions" \
     PI_CODING_AGENT_DIR="$SMOKE_HOME/.pi/agent" \
     PI_CODING_AGENT_SESSION_DIR="$SMOKE_HOME/.pi/agent/sessions" \
     npm_config_cache="$SMOKE_HOME/.npm" \
     bash -euo pipefail -c '
       mkdir -p install && cd install
       npm init -y >/dev/null
       npm install "$1" "$2" --ignore-scripts
       ./node_modules/.bin/opendmo --version
       ./node_modules/.bin/opendmo --list-models | head
     ' _ "$NPMDIR/opendmo-linux-x64-<version>.tgz" "$NPMDIR/opendmo-<version>.tgz" )
   # bare `opendmo` starts the TUI; run it in tmux with the same isolated HOME/XDG/agent env to confirm a clean boot
   rm -rf "$SMOKE_HOME"

   # e. Publish platform package FIRST, launcher SECOND (its optionalDependency must resolve)
   npm publish "$NPMDIR/opendmo-linux-x64-<version>.tgz" --access public
   npm publish "$NPMDIR/opendmo-<version>.tgz" --access public
   ```
   Publish needs a machine logged in to npm (`npm whoami` resolves) and an interactive terminal (passkey/OTP); it cannot run headless. npm rejects a version already on the registry, so if one package published and the other failed, republish only the missing one. After both are live, purge the jsdelivr CDN so `install.sh` and the `curl | bash` one-liner resolve the new version:
   ```bash
   curl -s https://purge.jsdelivr.net/npm/opendmo/install.sh
   curl -s https://purge.jsdelivr.net/npm/opendmo
   ```
   Alternative when you cannot download the CI payload: `./scripts/build-binaries.sh --platform linux-x64` rebuilds it locally (needs bun on PATH; fetches fd/rg from GitHub), but the binary will not be bit-identical to the Release payload.

## User Override

If the user's instructions conflict with any rule in this document, ask for explicit confirmation before overriding. Only then execute their instructions.
