# Changelog

## [Unreleased]

open-dmo release history. Upstream pi history lives in the git log
(pre-fork) and at https://github.com/earendil-works/pi.

### Changed

- open-dmo is open source: the license is the AGPL-3.0-only in place of the freeware EULA. The npm packages name the license and say where the source of their version is. pi's MIT notice and those of the bundled dependencies still ship in `THIRD-PARTY-NOTICES.md`.
- `scripts/release.mjs` now prepares release files and `next-cycle` `[Unreleased]` changelog headers in the working tree without committing, tagging, or pushing, separating release preparation from publishing.

### Fixed

- A newly joined office layer keeps the hub's line endings. On a machine where git converts them (the Git for Windows default), every pack file looked edited by the office, so `hub update-packs` applied nothing.
- Shipped `packs/base/gitignore.template` instead of `packs/base/.gitignore` (rendered as `.gitignore` on compose and pack update) so `npm pack` preserves hub ignore rules; extended ignore rules (`office-join.yaml`, `office_key.pub`, `sessions/`), switched `office sync --shared` to an explicit shared allowlist with dynamic agent/session dir exclusion, and blocked `office sync` before commit or push when any protected file is already staged or present in outgoing local commits.
- `scripts/test.sh` now runs tests in an isolated temporary `HOME`, `XDG_*`, agent, and session directories (`OPENDMO_CODING_AGENT_SESSION_DIR`, `PI_CODING_AGENT_SESSION_DIR`) instead of moving and restoring `~/.pi/agent/auth.json`.
- `employee create` rejoins now refuse before discarding unpublished local commits ahead of the hub and keep the existing `office_key` and git SSH configuration intact when a rejoin fails reachability or seat validation.
- Reset `balanced` write approvals and `autonomous` session handshakes on `new`, `resume`, and `fork` session boundaries while preserving them across same-session `reload`.
- Updated the docs site metadata and landing page to state `AGPL-3.0-only`.

## [0.3.1] - 2026-07-18

### Fixed

- Seeding a hub no longer races git's detached auto-maintenance when deleting the temporary seed checkout (`ENOTEMPTY` on `.git`, seen on CI): the throwaway repo disables auto gc and the cleanup retries.

## [0.3.0] - 2026-07-18

### Breaking Changes

- The env-var control surface is now opendmo-named end to end: `OPENDMO_OFFLINE`, `OPENDMO_TELEMETRY`, `OPENDMO_SHARE_VIEWER_URL`, `OPENDMO_PACKAGE_DIR`, `OPENDMO_SKIP_VERSION_CHECK`, `OPENDMO_EXPERIMENTAL`, `OPENDMO_TIMING`, `OPENDMO_STARTUP_BENCHMARK`, `OPENDMO_CLEAR_ON_SHRINK`, `OPENDMO_HARDWARE_CURSOR`, `OPENDMO_CACHE_RETENTION`, `OPENDMO_OAUTH_CALLBACK_HOST`, and the `OPENDMO_CODING_AGENT` child-process marker. The old `PI_*` names are ignored: a machine running both pi and opendmo gets zero env cross-contamination in either direction.
- The white-label seam key in package.json is renamed `piConfig` → `appConfig` (same shape). The published platform package carries `appConfig`.

### Added

- Desktop confirm envelope: with `OPENDMO_DESKTOP=1` (set only by the desktop shell's session children) the extension's tool confirms carry a structured JSON envelope — tool, action type, destructive flag, tier, prose, and approval evidence (the call's arguments plus, for `filesystem.write`, the current file content for a real diff). Long evidence text is capped at 20k characters WITH explicit truncation markers, so a cut diff can never present itself as the whole file. Without the env var, confirm messages stay plain prose (TUI unchanged, regression-locked).
- `ActivityFilter` gained a `task` field: filter the activity log to entries referencing one task id (the desktop task-detail history slice).
- `fd` and `ripgrep` ship in the release payload (`bin/` next to the binary) so the first TUI launch needs no network. Previously the binary downloaded them from GitHub on first run, which an air-gapped office cannot reach; the engine now resolves the bundled copies first (then a prior download, then system PATH, then the download as a last resort). `build-binaries.sh` fetches them at build time and degrades cleanly (a build machine without network just omits them and the runtime download stays as the fallback).

### Changed

- Joining a seat that has exactly one computed agent now auto-pairs it: a fresh join lands ready to work instead of "not paired". Seats with two or more agents still require a deliberate `employee switch`, and a seat with no agents stays unpaired.

### Fixed

- opendmo no longer phones home to pi.dev: the install-telemetry ping (`https://pi.dev/api/report-install`, previously default-ON) and the pi-branded provider attribution headers (OpenRouter `HTTP-Referer: https://pi.dev` / `X-OpenRouter-Title: pi`, NVIDIA `Pi`, Cloudflare `pi-coding-agent`) are hard-disabled for white-label distributions, matching the published "no telemetry" claim. The OpenCode session header now identifies as `opendmo`, and the network User-Agent derives from the app name.
- `/share` no longer prints a `https://pi.dev/session/` viewer link: white-label builds share the plain gist URL (set `OPENDMO_SHARE_VIEWER_URL` to add a viewer).
- `opendmo update` on a binary install no longer points at pi's GitHub releases page; it prints `npm i -g opendmo@latest`.
- In-app changelog rendering no longer rewrites links to upstream pi's GitHub, and the legacy-extension migration warning no longer prints pi's docs URLs.
- User-facing strings that said "pi" (extension-failure hint, trust/restart messages, tmux hint, crash banner, `--help` env rows) now use the app's own name, and editor/clipboard temp files are `opendmo-*` named.
- Shipped theme files no longer carry upstream `$schema` URLs.

## [0.2.9] - 2026-07-13

### Fixed

- Concurrent syncs no longer conflict on the derived activity index: `packs/base/.gitignore` had pinned the pre-remodel `activity/index.yaml` path, so the real cache at `system/activity/index.yaml` rode every sync and every cross-machine merge collided on it. The ignore now names `system/activity/index.yaml`; the cache is rebuilt locally after each sync and never travels.
- Concurrent pushes to the working-tree hub (`receive.denyCurrentBranch=updateInstead`) no longer wedge it dirty ("Working directory has staged changes") and reject every subsequent sync office-wide. The `system/office-git` forced-command wrapper serializes receives with `flock` and heals a stale index via marker-gated tree-equality (reset to HEAD only when the worktree already equals HEAD), never touching a legitimate admin mid-edit index state.
- A pickup-race loser no longer commits git conflict markers into task YAML and pushes unparseable state office-wide. `office sync` resolves merges semantically: `system/tasks/*` resolves hub-wins plus a "rerun your move" note, `system/activity/*` is an append-only union, and anything else refuses and stops before pushing.
- Push contention and an unreachable hub are distinct sync outcomes instead of both wearing the merge-conflict frame: `busy` ("The hub is busy (another sync landed first). Run `opendmo office sync` again"), `offline` (local work committed but unpublished), and a genuine unresolved `conflict` each report differently.
- `standing()` names the working-roster axis, not just authority: a homed-but-unseated new hire (no agent row) is told "no agent row — the working roster is departments/*/agents.yaml" instead of reading as a full member.
- `employee doctor`/`hub doctor` no longer flag a departed employee's TERMINAL (done) cards as broken ownership: terminal tasks are history and are skipped, so only live tasks' owners must resolve.
- Board render fixes: the `backlog` bucket renders in both default views (`manager_default` and `employee_default`; the employee view also gains `upstream`), overlay words and `urgent` append to the task line, and members see upstream headline counts. The hire-later note is deduped on every owner-setting surface.

## [0.2.8] - 2026-07-11

The 0.2.x series (0.2.0 through 0.2.8) shipped as incremental manual releases without per-version changelog cuts. The changes below are the cumulative set; for the version each landed in, see the `chore: bump to 0.2.x` commits in the git log.

### Breaking Changes

- Office model remodel (pack 0.6.0), human-centric: the org chart lives on the humans — `departments/<d>/employees.yaml` rows carry `authority` (`member`|`lead`|`manager`, exactly one manager per department) and `reports_to` (employee ids); `managements.yaml` is REMOVED. Agent rows are pure work assignments (employee × capability), membership is inferred from them, and escalation is DERIVED from each manager's `reports_to` (never stored). A task without an owner IS the department backlog. Existing hubs predating the pack layout need re-provisioning; pack-layout hubs take `opendmo hub update-packs`.
- The CLI is recut to noun-first namespaces; the old top-level commands are REMOVED with no aliases. Renames: `init --join`/`init --remote`/`init` → `employee create` (auto-finds `./office-join.yaml`, `--join <file>` overrides, manual prompts otherwise); `doctor` → `employee doctor`; `doctor --office <dir>` → `hub doctor [<dir>]` (defaults to `~/opendmo-hub/office`); `sync` → `office sync`; `office` → `office show`; `board` → `board show`; `pending` → `board pending`; `switch`/`agents`/`ask`/`sign`/`log` → `employee <verb>`. `init --hub` loses its CLI form (seeding stays internal). `queue` (deprecated alias) and `dispatch` (removed-stub) are gone, as is the `/queue` TUI alias. Retired commands print one generic "commands are namespaced" error instead of falling through to a chat session.
- Joining is id-only: `employee create` asks for the employee id and nothing else — name, email, and title come FROM the roster row (you claim a seat, you don't describe yourself). Every join, remote included, syncs the office first and validates the id against it; an id not in the roster is refused at the door with a teaching error (previously a remote join accepted any typed id and only failed later). The `--name` flag is honored only as a bootstrap fallback when the office has no roster yet (a `--no-seed` hub before its first roster commit). A successful join greets you with your roster name, title, and home department.

### Added

- `system/llm.yaml` — the office's ONE LLM config surface (pack 0.9.0), living IN the office tree: endpoint, model, and api key (literal or `env://` reference), committed and synced like all office content. `hub create` writes and commits it; a rerun with a new key or model updates it — every employee picks the change up on their next sync or launch, with NO rejoin (the provider registry regenerates from the resolved config at every session start and after `office sync`). Precedence: a personal `llm:` block in `~/.open-dmo/config.yaml` overrides (a personal endpoint must bring its own key — the office credential never rides to a personally chosen origin; a model-only override rides the office endpoint); then `system/llm.yaml`; then defaults. The join file's `llm` block becomes an optional BOOTSTRAP fallback: joins keep it as `bootstrap_llm` in the personal config — a tier BELOW the office file, so filling or rotating `system/llm.yaml` later always wins (it can never permanently shadow the office, unlike a personal `llm:` override). `hub create` compares VALUES (a hand-annotated llm.yaml with matching values is preserved; an uncommitted leftover is refused loudly), `office sync` fails non-zero when a pulled office config does not apply, and a complete personal override resolves even when the office file is broken.
- `opendmo hub create` asks for the LLM API key when run interactively (Enter = keyless, local endpoints only) and warns when an `https` endpoint is left keyless — previously the interactive form skipped the key entirely, standing up hosted offices whose every model call failed with a 401.
- `env://VAR` api keys work end to end: pass `--api-key env://OPENROUTER_API_KEY` at `hub create` and the REFERENCE (never the key) rides the join file and each employee's config; the runtime resolves it from that machine's environment at call time via the engine's `${VAR}` template. Previously only `employee doctor` resolved the reference while real model calls sent the literal `env://...` string as the bearer token. References are validated against the engine's variable-name grammar at `hub create` and at provider-config render (a near-miss like `env://BAD-NAME` is refused, never written as a broken template), and `hub create` warns when the variable is unset on the machine. `hub join-file` renders an env-ref key as such instead of "embedded". Literal keys are now escaped against the engine's template parser, so a key containing `$` is sent verbatim and a join file carrying a `!command` value can no longer trigger command execution on an employee machine at model-call time.
- Grouped `--help`: Hub / Employee / Office / Board & tasks sections; engine extension-manager rows are hidden (the commands still work).
- Colored installer output (TTY-only, `NO_COLOR` respected): step markers and checkmarks for resolve, download, verify, install. `hub create` output, `employee create` success, and doctor's ✔/⚠/✘ marks are colored the same way (chalk, auto-disabled off-TTY).
- Linux distribution: `opendmo-linux-x64.tar.gz` (compiled binary + assets + bundled hub seed) with `SHA256SUMS`, built by `scripts/build-binaries.sh` and published as a GitHub Release by the tag-driven workflow.
- `install.sh` — employee one-liner installer: checksum-verified, per-user (`~/.local/share/opendmo` + wrapper in `~/.local/bin`), no sudo, `OPENDMO_INSTALL_URL` override, `--version` pin, `--uninstall`.
- `opendmo employee create [--join <office-join.yaml>]` — one-file office join (auto-discovers `./office-join.yaml`, `--join` overrides): writes the office key, probes the hub, seeds it on the office's very first join (concurrent-seeder safe), wires the office LLM endpoint; git ops scoped via `core.sshCommand`, `~/.ssh` untouched.
- First interactive run with no office joined offers the join flow before the session composes.
- `opendmo employee doctor` — checks git, office layer, hub reachability, LLM endpoint (3s timeout), version; non-zero exit names the failing check.
- Shift+Tab toggles /ask ↔ /act mode; the current mode is always visible in the footer (thinking-level cycling moved to Alt+T).
- `/effort` command to set reasoning effort (`off`·`minimal`·`low`·`medium`·`high`·`xhigh`), with a picker, direct argument, and autocomplete.
- Letterhead welcome banner on startup: a wordmark masthead (tagline plus a built-by/version ledger over a full-width rule; words only, no logo art), Human and Agent as equal seats, a full-field Board digest, and the day's tip in a grey box. Drops to a compact ledger on narrow terminals and to the plain version line when even that cannot fit.
- The working status line is alive while a turn runs: a soft highlight sweeps the message, the verb rotates through a small set of office verbs, and an elapsed clock plus the interrupt hint ride every state ("Filing... (4m 07s · escape to interrupt)"). Extension-set messages show verbatim under the same clock.
- Startup preview scripts (`scripts/preview-welcome.sh`, `scripts/preview-install.sh`): render every banner data state at several widths and a term.ts specimen page with composed wizard transcripts, so banner and installer changes are seen before they ship.
- npm distribution: `npm i -g opendmo` installs a dependency-free launcher package whose shim execs the compiled binary from the `opendmo-linux-x64` platform package (built by `scripts/build-npm-packages.mjs`; clipboard ships bundled inside the platform package).
- `opendmo hub create` — office-server setup inside the binary: working-tree office repo (`receive.denyCurrentBranch=updateInstead`), seeded from the bundled packs (`--no-seed` opts out), optional `--shared-key` git-only office key (revoked by a rerun without the flag), and `office-join.yaml`. Prompts for entity/endpoint/model when run interactively.
- Per-department `assets.yaml`: what a department owns (systems, dashboards, datasets, and workflows ride as assets), each with ONE accountable employee as `owner`. "Who owns X" is office data; dangling owners are doctor-checked.
- Interactive kanban Board in the TUI (`/board` on a terminal): columns are workflow states, cards are own ∪ downstream ∪ claimable backlog; h/l–j/k navigation, enter shows the focused card's legal moves, `t` takes a backlog card. Every move goes through the same validated engine path as the commands; filters still render the text board.
- Hub admin is an ORG role (level 3): admin verbs against the machine's own hub require the joined employee to be homed in the `opendmo-administration` department — the hub's admin staff, read from `employees.yaml`, never configured anywhere else. Before that roster has people (unjoined account, still-skeleton office, or an empty admin department) the hub folder's owner keeps bootstrap admin. A joined non-admin employee — including the office's org root, the CDO — gets a teaching refusal naming the admin department. Explicit-dir forms (`hub show <dir>`) stay open as inspection tools, same posture as `hub doctor <dir>`; the CLI gate is a courtesy rail, not security — the account's files were always readable.
- `opendmo hub create` seeds the hub admins: an interactive loop (id + name per admin, Enter to finish) writes `departments/opendmo-administration/employees.yaml` and commits it. The first admin becomes the department's manager reporting to the office's root manager (the CDO) — the admin department hangs under the org root as its 14th unit; later admins report to the first. `--admin-id`/`--admin-name` seed one admin non-interactively; a rerun with admins already present skips the step.
- Hub self-join: `opendmo employee create` on the hub machine detects `~/opendmo-hub` and joins the admin's own office over the FILESYSTEM path — no office key written, no ssh loop to the machine itself. Only `opendmo-administration` members work on the hub box (bootstrap-open until admins are seeded); everyone else joins from their own machine. An explicit `--join <file>` still joins a different office.
- Hub admin surface: presence of `~/opendmo-hub` gates admin (filesystem ownership, no separate credential). Bare `opendmo` on the hub machine shows an admin status banner (entity, hub URL, join file, office counts, doctor summary), then prompts for an employee id to badge in as an admin (Enter exits; a successful self-join continues straight into the TUI). A layer that is ALREADY joined to this hub is re-checked against the current admin roster on every interactive startup — a join made during the empty-admin bootstrap (or routed around the badge-in via an explicit `--join`) stops working once real admins are seeded; layers joined to a different office pass. New read verbs, each taking an optional hub dir: `hub show` (the status page), `hub board` (every task, one line each), `hub employees` (roster with authority, home department, agent counts), `hub join-file` (path + what it carries; key never printed).

### Changed

- The hub's private files move into `~/opendmo-hub/system/` (a sibling of `office/`, NEVER the synced repo): `office-join.yaml`, `office-key`, `office-key.pub` now live there instead of loose at the hub root. `hub create` writes them there and migrates a pre-`system/` hub's loose root files on the next rerun (no key regeneration); `hubPresence` falls back to the old root path so existing hubs keep resolving until a rerun migrates them.
- The base pack (0.7.0) ships the office FILLED: all 13 DMO departments with 91 placeholder seats (complete structure, generic people and emails to rename), replacing the single FILL-ME `example-department` skeleton. `opendmo hub create` now stands up a working org on day one — `hub show` reads "91 employees, 91 agents, 13 departments", `hub employees`/`hub board` work immediately, and the admin's setup TODO shrinks to the entity-identity files (entity.md, contacts, domains, policy) plus renaming the placeholder people. Hubs created before 0.7.0: `hub update-packs` ADDS the 13 departments but leaves the old `example-department` skeleton in place, which blocks office composition — delete `departments/example-department/` (or recreate the hub) after updating.
- The base pack (0.8.0) adds `opendmo-administration` as the office's 14th department: the hub's admin staff, shipped with an empty roster that `opendmo hub create` seeds interactively. Existing hubs get it via `hub update-packs` (until admins are seeded there, hub commands stay bootstrap-open as before).
- Doctor's `skeletons` check is now an advisory warning (`⚠`, exit 0): FILL-ME files are the admin's setup TODO, not breakage. Only real failures set a nonzero exit.
- The first-run TUI join offer discovers `./office-join.yaml` and offers it as the default instead of asking for a path cold.
- `install.sh` downloads from the public npm registry by default (the `opendmo-linux-x64` package, verified against the registry's sha512 integrity); the GitHub Releases path is gone. Office-internal payload servers keep working via `--url`/`OPENDMO_INSTALL_URL` + `SHA256SUMS`. New flags: `--registry`/`OPENDMO_NPM_REGISTRY`; `--version` now pins the npm package version.
- Relicensed from MIT to a closed-source freeware EULA: free to install and use, no modification, redistribution, or reverse engineering. Upstream pi's MIT notice and all bundled dependency licenses now ship in `THIRD-PARTY-NOTICES.md` (generated by `scripts/generate-third-party-notices.mjs`), included in every release payload.
- One terminal design vocabulary across the install → hub create → first-run flow (`src/opendmo/term.ts` + matching `install.sh` helpers). The palette is green + grey + white: green marks what you type (commands, the `▸`/`?` glyphs) and success, yellow warnings, red failures, bold section headers and key nouns, dim labels and explanations — the former cyan/teal accents are gone from every surface, including the TUI status spinners. Every report is a labeled block (dim aligned labels, plain values) and explanations move to their own dim line under the value instead of riding 130-char `—` suffixes that wrapped mid-word at 80 cols. Doctor marks unify to `✓`/`!`/`✗`.
- `opendmo hub create` reads as three phases: questions grouped under `[1/3] Office`, `[2/3] LLM`, `[3/3] Hub admins` headers (with dim example hints above each prompt), then `▸` work steps, then ONE `✓ Hub ready` report block plus Next steps — admin-seeding prompts no longer interleave with the result summary. The API key prompt is masked (raw-mode `*` echo); the secret never lands in the terminal or its scrollback.
- `hub show`/bare-`opendmo` status, `hub join-file`, `office sync`, and the join welcomes rewrapped into the same labeled-block shape; counts use `·` separators; home paths render `~`-shortened. The post-join welcome is a verdict line plus office/home/launch rows instead of one packed sentence.
- First-run fd/ripgrep bootstrap prints as dim `▸ downloading …` / `✓ … ready` lines instead of bare "not found. Downloading..." noise, and the startup resource listing no longer shows the built-in `<inline:opendmoExtension>` row.
- The `hub create` and manual-join wizards open with a masthead (title, dim purpose line, full-width rule) and their "Next steps" / "Edit the office" closings render as grey guide boxes — the banner's field vocabulary (`fieldWidth`/`rule`/`mast`/`guideBox` in term.ts).

### Fixed

- Bare `opendmo` on a hub machine now prints the admin status page and exits. In 0.2.2 the page was printed and then immediately erased by the TUI repaint, and the session continued into a dead chat ("No models available" — an unjoined machine has no office LLM). A joined admin still gets the normal TUI.
- `--help` and `--list-models` on a machine with no office joined printed the first-run join prompt before answering; metadata commands now answer and exit without interrogating (same guard first-time setup already had).
- `opendmo employee ask` inside compiled binaries: the self-spawn passed Node's argv[1] convention into the Bun executable, which parsed it as a positional argument.
- The `opendmo-linux-x64` npm page showed upstream pi's README: the payload carried `packages/coding-agent/README.md` (still pi's, kept for the vendored engine). The payload now ships the repo-root open-dmo README, and the platform npm package gets its own purpose-written README (0.1.1 republish).
- Fresh sessions no longer dump the inherited upstream changelog on startup.
- Startup onboarding line and the Bun binary name no longer reference the upstream brand.
- The welcome banner no longer shows `Office FILL-ME`: template placeholders (`FILL-ME`, `[…]`) never render, and the office name typed at `hub create` rides the join file into the personal config (`entity:`) as the display fallback until `entity.md` is filled — a filled entity.md still wins.
- The welcome banner's Model row shows the RESOLVED LLM (personal override > synced `system/llm.yaml` > join-file bootstrap) instead of reading the personal config alone — a freshly joined office no longer greets its admin with "not configured" while the office LLM is set. Kernel defaults still render as "not configured".
- The Board panel border no longer breaks when a board row is wider than the identity columns (a lone Agent panel over a long hub row): the panel widens to its content.

### Removed

- `setup-hub.sh` — folded into the binary as `opendmo hub create` (`setup-hub.ps1` stays for the deferred Windows hub flow).
- The startup resource listing no longer prints `[Context]` and `[Skills]`: context files and skills are standing furniture of every session. The screen keeps what changes — prompts, extensions, themes, and conflict warnings.

## [0.1.0] - 2026-07-01

Initial open-dmo release, forked from pi.

### Added

- Rebrand to `opendmo` (bin `opendmo`, state dir `.open-dmo`), coding surface stripped for office work.
- Personal/shared layers with `opendmo init`, `init --hub`, and `sync`.
- Agent registry + role hierarchy with LCA dispatch authority and 8 seed role agents.
- The DMO harness: sandbox, tier policy gate, six tools, activity logging, `/ask` `/act` `/switch`.
- Activity index + visibility slice, manager-gated cross-role dispatch, `/pending`.
- Knowledge base: framework slices, 12-concept cross-map, rulings overlay, contacts awareness.
- Deliverable workflow: EN+AR templates, versioning + sign-off, direct-edit preservation, `/sign`.
- Headless ask mode, 3-user live demo, gated e2e suite, quickstart.
