# FORK-NOTES — upstream divergence ledger

open-dmo is a fork of [badlogic/pi-mono](https://github.com/badlogic/pi-mono)
(remote `upstream`). Upstream fixes arrive only via deliberate cherry-picks.
**Consult this ledger before every cherry-pick** — these are the files where
conflicts are ours to own. Discipline: prefer NEW files under
`packages/coding-agent/src/opendmo/`; touch upstream files only at minimal
caller-level seams, and record every touch here.

Fork point: upstream/main merged 2026-07-03.

| Upstream file | Why we touched it |
|---|---|
| `README.md` | Replaced with the open-dmo README (pi's preserved at `docs/upstream-pi.md`) |
| `LICENSE` | AGPL-3.0-only, the official text unchanged (2026-12-17; a closed-source freeware EULA from 2026-07-10 before that). Mario Zechner's MIT notice stays whole in `THIRD-PARTY-NOTICES.md`, as MIT requires |
| `package.json` (root) | Renamed monorepo `open-dmo-monorepo`; dropped example-extension workspaces (they pin the old coding-agent package name) |
| `packages/coding-agent/package.json` | Rebrand: name `opendmo` v0.2.1, bin `opendmo`, `piConfig.configDir: ".open-dmo"` (state-dir isolation from personal pi) |
| `package-lock.json` | Regenerated after workspace changes |
| `packages/coding-agent/vitest.config.ts` | Excluded 9 upstream test files that assert the `.pi` brand literal (trust-manager, settings-manager ×2, first-time-setup, package-manager, resource-loader, package-command-paths, stdout-cleanliness, 2781-skill-collision). Re-enable by making their assertions CONFIG_DIR_NAME-relative |
| `package.json` (root, `check` script) | Dropped `check:install-lock:coding-agent` from the pre-commit chain — it builds an offline installer from npm-registry tarballs of the *published* package, which `opendmo` isn't. Revisit at M9 when the repo-based offline bundle is built; the script itself is kept |
| `package.json` (root, `build` script) | Dropped `orchestrator` from the build chain — unused by opendmo, and its fetch typings broke after lockfile regeneration. Repo reorg (2026-07-10): `packages/orchestrator/` deleted outright (it depended on the pre-rebrand `@earendil-works/pi-coding-agent` name); tsconfig path mappings for `pi-orchestrator` and the never-existing `pi-agent-old` removed, lockfile regenerated. Git history keeps the package |
| `packages/coding-agent/package.json` (`piConfig.name`) | `"opendmo"` — drives APP_NAME, title, and env prefix (`OPENDMO_CODING_AGENT_DIR`); upstream white-label mechanism |
| `packages/coding-agent/src/main.ts` | M2 seam (2 blocks): forces `noTools: "builtin"` + `excludeTools: STRIPPED_BUILTIN_TOOLS` (coding tools unreachable, CLI flags can't re-enable); `resourceLoaderOptions.systemPromptOverride` → `renderSystemPrompt()` from `src/opendmo/prompt.ts`. M3: `handleOpendmoCommand()` dispatch (init/sync) before upstream command parsing |
| `packages/coding-agent/src/cli.ts` | Bin entry passes `extensionFactories: [opendmoExtension]` to main() (M5) |
| `packages/coding-agent/src/cli/args.ts` | Help description line: coding-assistant blurb → DMO office blurb; M3–M9: opendmo command rows in help (init/--hub/sync/agents/ask/sign/log/pending); architecture phase (2026-07-05): queue/task/hub update-packs rows, sync --shared, doctor row wording; P7 (2026-07-07): help rows recut to the v2 vocabulary — `board`/`office`/`switch` rows added, `agents` "roles"→"agents", `queue` shown deprecated, `dispatch` shown as the Board redirect |
| `test/theme-export.test.ts`, `test/theme-picker.test.ts`, `test/suite/regressions/2791-fswatch-error-crash.test.ts` | Env-name swap `PI_CODING_AGENT_DIR` → `OPENDMO_CODING_AGENT_DIR` (brand fallout; behavior tests kept) |
| `src/utils/version-check.ts` | White-label guard: non-official distributions never consult pi.dev's release channel (its versions describe pi; "updating" would overwrite the fork). Kills the TUI update banner. `test/version-check.test.ts` excluded accordingly |
| `src/package-manager-cli.ts` | `update self` for `opendmo` refuses with repo-update instructions instead of npm-installing pi's package over the fork |
| `scripts/build-binaries.sh` | Distribution phase (2026-07-04): opendmo-named payload builder — linux-x64 release matrix (other targets stay buildable via `--platform`), bundled `seed/` next to the binary, `install.sh`/`setup-hub.sh` copied in, `SHA256SUMS` over the payload dir; upstream `docs/`+`examples/` dropped from the payload |
| `.github/workflows/build-binaries.yml` | Distribution phase: payload dir staged wholesale (no per-asset list), `pi-*` asset names gone, npm-publish job deleted (its `npm test` gate moved into the build job — ci.yml never fires on tags) |
| `packages/coding-agent/package.json` (scripts) | Deleted `build:binary` + `copy-binary-assets`: a drifted duplicate of `build-binaries.sh`'s compile+payload, referenced nowhere |
| `packages/coding-agent/src/main.ts` | Distribution phase: first-run join offer (interactive + TTY only, before runtime composition) — see `src/opendmo/cli.ts` `joinOffice()` |
| `packages/coding-agent/src/cli/args.ts` | Help rows for `init --join` and `doctor` |
| `scripts/release.mjs` | Dropped the install-lock regeneration step (script deleted, below). Hardened (2026-12-18): strictly prepares release diffs (`<major\|minor\|patch\|x.y.z>`) or `[Unreleased]` headers (`next-cycle`) in the working tree without committing, tagging, or pushing |
| deleted: `scripts/publish.mjs`, `scripts/local-release.mjs`, `scripts/generate-coding-agent-install-lock.mjs`, `packages/coding-agent/install-lock/` | npm-publish leg dropped entirely (distribution decisions 2026-07-04); local-release superseded by `install.sh` + the VM harness. The earlier "revisit install-lock at M9" note is void: the npm offline bundle is dropped, air-gapped install is a later-phase feature in its own right |
| `.github/workflows/ci.yml` | Windows phase (2026-07-04): added `dmo-tests-windows` job — the DMO-layer vitest suite (`opendmo-*`) on `windows-latest`. The engine-wide suite stays Linux-only |
| `scripts/build-binaries.sh` + `.github/workflows/build-binaries.yml` | Windows phase: `install.ps1` joins the payload script list (workflow change is comment-only — it stages the payload dir wholesale) |
| `scripts/build-binaries.sh` | Windows hub phase (2026-07-05): `setup-hub.ps1` joins the payload script list (the script itself is a NEW fork file, `scripts/setup-hub.ps1`) |
| `scripts/build-binaries.sh` | Pack phase (2026-07-05): payload ships `packs/` instead of `seed/` (seed became `packs/base` + `pack.yaml`; compose happens at hub init) |
| `CONTRIBUTING.md` | Repo reorg (2026-07-10): rewritten for the fork (opendmo-layer-first rule, FORK-NOTES discipline, upstream credit); pi's contribution-gate/Discord specifics dropped |
| `SECURITY.md` | Repo reorg (2026-07-10): rebranded to open-dmo's trust model (incl. the office hub); reporting via GitHub Security Advisories on this repo, engine issues also upstream |
| `test.sh` | Repo reorg (2026-07-10): moved to `scripts/test.sh`; stale `stream.ts` comment fixed. Hardened (2026-12-18): runs inside a fresh scratch `HOME` + XDG/agent dirs instead of moving live `~/.open-dmo` and `~/.pi` `auth.json` files aside |
| deleted: `scripts/{cost,stats,tool-stats}.ts`, `scripts/{read,edit}-tool-stats.mjs`, `scripts/session-context-stats.mjs`, `scripts/session-transcripts.ts`, `scripts/repro-5893-wsl-bash.mjs`, `scripts/update-source-imports-to-ts.sh` | Repo reorg (2026-07-10): pi-inherited analytics/one-off utilities, referenced nowhere in this fork |
| `AGENTS.md` | Adapted from upstream at fork time; repo reorg (2026-07-10) updated launcher paths to `scripts/` |
| `LICENSE`, `package.json` (all four workspaces), `scripts/build-binaries.sh` | Freeware phase (2026-07-10): relicensed to the closed-source freeware EULA, `THIRD-PARTY-NOTICES.md` generated + shipped in every payload, all workspace packages `private: true`; published artifacts are `opendmo` (launcher) + `opendmo-linux-x64` (binary) via `scripts/build-npm-packages.mjs` |
| deleted: `scripts/setup-hub.sh` | Freeware phase (2026-07-10): folded into the binary as `opendmo hub create` (`src/opendmo/hub.ts`); `setup-hub.ps1` stays for the deferred Windows hub flow |
| `src/package-manager-cli.ts` | Freeware phase (2026-07-10): the self-update refusal keys on APP_NAME instead of PACKAGE_NAME (the npm platform package is `opendmo-linux-x64`; the old guard would have fetched upstream pi releases) and points at `npm i -g opendmo@latest` |
| `package.json` (all five workspaces), `README.md` of `packages/{agent,ai,coding-agent}`, `CONTRIBUTING.md`, `SECURITY.md` | Open source phase (2026-12-17): `license` is `AGPL-3.0-only` everywhere, the engine packages included, since they carry our changes; contributor agreement added |
| deleted: `.github/APPROVED_CONTRIBUTORS`, `.github/workflows/{approve-contributor,issue-gate,pr-gate,issue-triage-labels,remove-inprogress-on-close}.yml`, `.github/ISSUE_TEMPLATE/package-report.yml`; updated: `.github/ISSUE_TEMPLATE/{bug,contribution,config}.yml` | Open source phase (2026-12-18): dropped pi's auto-close contributor gate, approved-contributors list and pi.dev package report form; pointed issue forms and `AGENTS.md` at `AlharbiAbdullah/open-dmo` |
| `biome.json` | Desktop app phase (2026-07-18): `files.includes` gains `.tsx` globs plus `packages/desktop/renderer/**` sources/CSS/configs and `packages/desktop/scripts/**/*.mjs` |
| `package.json` (root, `build` + `check` scripts) | Desktop app phase (2026-07-18): `build` chain gains the desktop legs; `check` gains `tsgo -p packages/desktop/src` + `tsgo -p packages/desktop/renderer` (its own projects — electron ambient types and DOM/JSX stay out of the root Node16 project) |
| `tsconfig.json` (root) | Desktop app phase (2026-07-18): `packages/desktop/**` added to `exclude` (checked by the two desktop projects above) |
| `packages/coding-agent/src/config.ts` | Identity separation (2026-07-18): `piConfig` key read as `appConfig`; `IS_WHITE_LABEL` exported; derived `ENV_*` name constants (OFFLINE, SKIP_VERSION_CHECK, TELEMETRY, EXPERIMENTAL, TIMING, STARTUP_BENCHMARK, CLEAR_ON_SHRINK, HARDWARE_CURSOR, CODING_AGENT marker, SHARE_VIEWER_URL); `OPENDMO_PACKAGE_DIR` literal (bootstrap, pre-APP_NAME); share viewer has NO default for white-label (returns undefined); bun-binary update instruction prints `npm i -g <pkg>@latest` instead of pi's releases page |
| `packages/{coding-agent,desktop}/package.json` | Identity separation: `piConfig` → `appConfig` (build-npm-packages.mjs copies it verbatim into the published platform package) |
| `packages/coding-agent/src/core/telemetry.ts` | Identity separation: `isInstallTelemetryEnabled()` hard-false for white-label — kills the default-ON `pi.dev/api/report-install` ping AND the pi-branded provider attribution headers in one seam |
| `packages/coding-agent/src/core/provider-attribution.ts` | `x-opencode-client` header sends APP_NAME instead of `"pi"` (was ungated by telemetry) |
| `packages/coding-agent/src/utils/{pi-user-agent,changelog}.ts` | User-Agent derives from APP_NAME; changelog link rewrite to `github.com/earendil-works/pi` is a no-op for white-label |
| `packages/coding-agent/src/{main,cli,rpc-entry,migrations,package-manager-cli}.ts`, `src/core/{experimental,timings,settings-manager,package-manager}.ts`, `src/utils/{tools-manager,version-check}.ts`, `src/modes/interactive/interactive-mode.ts`, `src/cli/args.ts` | Identity separation: all `PI_*` env reads/sets go through the derived `ENV_*` constants; "pi" user-facing strings (hint, restart/trust, tmux, crash banner, help rows) use APP_NAME; migration-warning pi doc URLs gated off for white-label; `/share` prints gist-only when no viewer; temp files `${APP_NAME}-{editor,clipboard}-*` |
| `packages/tui/src/{tui,terminal}.ts` | Identity separation: `OPENDMO_{HARDWARE_CURSOR,CLEAR_ON_SHRINK,DEBUG_REDRAW,TUI_DEBUG,TUI_WRITE_LOG}`; debug/crash logs under `~/.open-dmo/agent/opendmo-*.log` (crash log previously created `~/.pi/` unconditionally); CURSOR_MARKER APC bytes `_pi:c` → `_odmo:c` |
| `packages/ai/src/api/*.ts`, `src/utils/oauth/{anthropic,openai-codex}.ts` | Identity separation: `OPENDMO_CACHE_RETENTION`, `OPENDMO_OAUTH_CALLBACK_HOST` |
| `packages/coding-agent/src/modes/interactive/theme/{dark,light}.json` | `$schema` URLs to earendil's GitHub removed (files ship in the payload) |
| coding-agent + ai + tui tests, `scripts/profile-coding-agent-node.mjs` | Env renames applied; `sdk-openrouter-attribution.test.ts` + `changelog.test.ts` now assert the WHITE-LABEL behavior (no attribution headers, no link rewrite); `rpc.test.ts` had silently leaked sessions into the real `~/.open-dmo` since the rebrand (it still passed `PI_CODING_AGENT_DIR`) — fixed by the rename |
| `packages/ai/scripts/generate-{models,image-models}.ts`, `packages/ai/src/providers/{cloudflare-ai-gateway,fireworks,github-copilot,opencode,opencode-go}.ts`, `packages/ai/src/{types,api/openai-responses}.ts` | Fresh model lists (2026-12-17): provider modules state their APIs instead of inferring them from today's list; `opencode-go` gains the Google and OpenAI Responses APIs; Kimi reads `kimi-code-plan-cn`; `supportsReasoningEffort` on `OpenAIResponsesCompat`; the generators exit 1 and keep the catalogs when a list cannot be fetched or a provider has no models, and escape listed names. Covered by `packages/ai/test/generate-models.test.ts` |
| `.github/workflows/{ci,build-binaries}.yml` | Fresh model lists (2026-12-17): a step after Build restores the stored model lists, because Check and Test name models that the fresh lists no longer hold |

## Removed pack content

Not upstream divergence, but recorded here so the removal is not lost.

- **`packs/base/agents/quality.md` + `packs/base/agents/security.md`** — the old
  data-quality and data-security roles. Removed in the employee-authority remodel
  (P2, 2026-07-06) when the 8 base roles were recut into the 17-capability set:
  they had no manager above them in the capability tree, so they were dropped
  (orphan rule, `.agent/decisions.md`). Their bodies live in git history only, and
  they return when the tree has a manager capability for them. The whole
  `packs/base/agents/` directory was deleted in the same recut (capabilities now
  live in `packs/base/capabilities/`).
