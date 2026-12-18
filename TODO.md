# opendmo TODO

Work items for this cycle. Each is self-contained so a fresh session (or a
separate git worktree) can pick it up without extra context.

---

## 1. Build an HTML presentation (Tetris style)

Create a single self-contained HTML presentation for opendmo, styled like pi's
Tetris block motif ("there are many agent harnesses, but this one is yours").

The through-line to tell:

- opendmo starts as bare software that works for everyone. The first block is
  the core: the software, the harness, the loop.
- On top of that base block, more blocks stack: frameworks, capabilities, and
  other add-ons. These ship with opendmo, and the user can add their own.
- Then blocks for employees and the office layer settle on top.
- The stack reads bottom-up as a progression: a universal base anyone can run,
  then optional layers, then the human-shaped office on top. Each block is a
  Tetris piece locking into the one below it.

Deliverable: one animated, self-contained HTML file (light/dark), block-first
with minimal words, that a viewer can open in a browser and immediately grasp
the layered model.

### Layout notes (Abdullah's vision)

Core framing: we are building a tool that is easily extendable, with
frameworks, employees, and business plugged in. Put that description on the
landing page.

Landing page:

- Show "opendmo" and the hook: "every task, paired".
- Tetris blocks scattered across the page.

Every page after the landing is cut in half: left half is words and
explanation (maybe some snippets), right half is the Tetris blocks. As the
viewer scrolls a page, a block falls and stacks.

- Page 1 (the harness / the engine): on scroll, one block falls down to
  illustrate the harness. Right half explains what the harness is, maybe some
  snippets. Framing: this is the part we are responsible for and we ship 100%
  of it.
- Page 2 (frameworks + capabilities + expertise, and what else?): for each,
  a block falls on top of the harness. Framing: we ship common frameworks,
  capabilities, etc., but it is also easy to edit, extend, and adjust. We
  publish ~50% of it.
- Page 3 (things the user must plug in): we ship the extendability; the user
  plugs in their business. Business, Employees, LLM, etc. Each gets its own
  Tetris block.
- Page 4: closing.

---

## 2. Fix desktop session directory resolution, switch verification, and fallback

Desktop session resume and explicit session switching have three gaps:

- **Hardcoded sessions directory:** `packages/desktop/src/main/session-manager.ts:160-174,184,448-460`
  calls `getSessionsDir()` directly in `open()` (`sessionPathFor`) and `list()`.
  The engine resolves the session directory via `ENV_SESSION_DIR` and
  `SettingsManager.getSessionDir()` (`packages/coding-agent/src/main.ts:589-594`).
  Custom session directories configured by env var or settings are missed by desktop.
- **Unchecked `switch_session` outcome:** `packages/desktop/src/main/session-manager.ts:167-170`
  awaits `this.request(hosted, { type: "switch_session", sessionPath: path })` and discards
  the returned data. RPC `switch_session` (`packages/coding-agent/src/modes/rpc/rpc-mode.ts:576-582`)
  returns `success(..., result)` even when `result.cancelled` is `true`, leaving the child on
  its previous/new session. `open()` never checks `result.cancelled` and never asserts that
  `resolved === sessionId`.
- **Silent fallback on explicit switch:** `packages/desktop/renderer/src/stores/session.ts:390-403,448-451`
  routes both startup resume (`start()`) and explicit user clicks (`switchTo(sessionId)`)
  through the same `open(remembered)` catch block, which clears the stored id and opens a
  brand-new session on any error instead of surfacing the failure when switching explicitly.

Fix and tests:

- Resolve the session directory through the same precedence as the engine (`ENV_SESSION_DIR`,
  settings `sessionDir`, default `getSessionsDir()`).
- Check `switch_session` response data for `cancelled: true` and verify `resolved === sessionId`;
  fail the open (and stop the child) if either check fails.
- Separate startup auto-resume fallback (only for genuinely missing remembered sessions) from
  explicit `switchTo(sessionId)` (surface error toast and keep the current session on failure).
- Add unit tests covering custom session dir, cancelled switch, mismatched resolved id, and
  explicit `switchTo` failure.

---

## 3. Separate activity index failure from task-state rollback

`appendActivity()` (`packages/coding-agent/src/opendmo/activity.ts:81-86,128-132`) appends
the JSONL record to `system/activity/<month>.jsonl` (`appendFileSync`) before updating the
local derived cache `system/activity/index.yaml` (`updateIndex` -> `writeFileSync`).

Callers in `packages/coding-agent/src/opendmo/tasks.ts` (`createTask` lines 256-277,
`transitionTask` lines 395-415, `createHandoff` lines 455-475) wrap `appendActivity()` in a
`try/catch` that rolls back the task YAML write on any throw. If `updateIndex()` throws after
`appendFileSync` has already succeeded, the task YAML change is undone while the JSONL audit
line remains on disk and syncs to the hub, producing an audit entry for a task mutation that
was rolled back.

Fix and tests:

- Treat `system/activity/index.yaml` strictly as a best-effort local derived cache (catch and
  warn or mark stale on `updateIndex` failure, or rebuild on read) so an index write failure
  cannot throw out of `appendActivity()` after the authoritative JSONL line has been written.
- Add regression tests where `index.yaml` cannot be written (for example, replaced by a
  directory or read-only target) verifying that task state and JSONL activity stay consistent.

---

## 4. Guard OpenRouter empty/no-tools model catalog and align release build source

Two related issues in model catalog generation and the release build workflow:

- **Empty/no-tools OpenRouter list passes silently:** `fetchOpenRouterModels()`
  (`packages/ai/scripts/generate-models.ts:597-608`) filters out models without `"tools"` and
  returns `[]` if OpenRouter returns an empty list or no tool-capable models. Later in the
  same script (`packages/ai/scripts/generate-models.ts:1930-1977`), hardcoded `"auto"` and
  `"openrouter/fusion"` aliases are unconditionally pushed under provider `"openrouter"`.
  Because those two synthetic entries exist, the empty-provider guard (`withoutModels`,
  lines 2061-2066) never triggers for `openrouter`, so a broken or empty upstream list wipes
  all real OpenRouter models and exits 0. Existing coverage
  (`packages/ai/test/generate-models.test.ts:181-188`) only tests a thrown network error.
- **Release binary vs tagged source mismatch:** `.github/workflows/build-binaries.yml:63-75`
  runs `npm run build` (which fetches fresh catalogs and compiles `dist/` from them), then
  runs `git restore packages/ai/src` before `npm test`, and then runs
  `./scripts/build-binaries.sh --skip-install --skip-build` (which bundles the fresh `dist/`).
  The shipped binary can therefore embed different model catalogs than the tagged
  `packages/ai/src` corresponding source and than the catalogs `npm test` checked.

Fix and tests:

- Check fetched OpenRouter model count before injecting hardcoded aliases, and fail non-zero
  leaving existing catalogs untouched when `fetchOpenRouterModels()` yields zero models. Add
  a regression test in `packages/ai/test/generate-models.test.ts` for empty and no-tools
  OpenRouter responses.
- Update the build and release flow (and the underlying stale test model IDs blocking fresh
  `npm run check`) so the tagged `packages/ai/src` files, `npm test`, `npm run check`, and
  the compiled release binary all use the exact same model catalogs.

---

## 5. Surface activity logging, merge-union, and JSONL read failures

Three paths silently drop or ignore activity audit data:

- **Silent tool-execution audit loss:** `logExecutedTool()`
  (`packages/coding-agent/src/opendmo/extension.ts:327-344`) wraps `appendActivity()` in an
  empty `catch {}` block. Any write failure (permissions, disk full, invalid path) leaves
  the tool execution unrecorded with no warning, error surface, or retry queue, despite the
  comment claiming sync surfaces missing entries.
- **Unchecked git stage reads during activity merge union:** `resolveMergeSemantically()`
  (`packages/coding-agent/src/opendmo/cli.ts:455-469`) runs `git show :2:<path>` and
  `git show :3:<path>` and uses `.stdout` without checking `.ok`. On a delete/modify
  conflict or git error on either stage, the missing stage contributes an empty string,
  silently dropping one side's activity entries and staging the truncated result.
- **Silent skip of corrupt JSONL lines:** `entriesWithRefs()` and `readActivity()`
  (`packages/coding-agent/src/opendmo/activity.ts:135-157,182-200`) silently ignore
  unparseable or schema-invalid lines when reading activity logs or rebuilding
  `system/activity/index.yaml`, hiding partial writes or corruption instead of surfacing a
  diagnostic count or doctor warning.

Fix and tests:

- Surface `logExecutedTool()` write failures (warning/stderr notification and retry or
  durable fallback signal) instead of swallowing them in an empty `catch {}`.
- In `resolveMergeSemantically()`, verify the exit status of `:2:`/`:3:` reads (handling
  genuine add/delete stages explicitly and refusing as unresolved on unexpected git errors).
- Return or record malformed-line diagnostics from `activity.ts` so `employee doctor` /
  `hub doctor` report corrupted JSONL lines rather than silently skipping them.
- Add regression tests covering failed `appendActivity()` during `tool_result`, delete/modify
  or failing `git show` during activity merge resolution, and corrupt JSONL lines.

---

## Before the first release

The source repository is open for inspection, but no release is published yet. In addition to
items 2 through 5 above, all nine items below must be resolved and proven with tests before
cutting the first installable release.

### 1. Sync and rejoin check `HEAD` while pushing or resetting `main` (Critical)

Paths:
- `packages/coding-agent/src/opendmo/cli.ts:371-399,520-525,587-588,610-611`
- `packages/coding-agent/src/opendmo/layer-sync.ts:28-49,72-74`

Evidence:
- `assertNoProtectedPathsInIndexOrOutgoing()` inspects `origin/main..HEAD` (`cli.ts:374`),
  while both `git push` calls push `main` (`cli.ts:588,611`). Nothing requires `HEAD` to be
  `main`. If a user checks out a clean branch while local `main` holds an unpublished
  credential or private session, the guard inspects the clean branch and `git push origin main`
  publishes the leak.
- `syncSharedLayer()` has the same mismatch: it counts unpublished commits via
  `rev-list --count FETCH_HEAD..HEAD` (`layer-sync.ts:40`), then resets `main` via
  `git checkout -B main origin/main` (`layer-sync.ts:74`). Unpublished commits on `main` can
  be dropped when another branch or a detached `HEAD` is checked out.

Fix and test that shows it:
- Refuse sync and rejoin unless `main` is checked out (or validate the exact ref being pushed
  or replaced and pin the reviewed SHA when pushing).
- Add tests where local `main` holds unpublished commits or a committed credential while a
  different branch or detached `HEAD` is checked out: assert `syncRepo()` refuses to push and
  `syncSharedLayer()` / `joinOffice()` refuses to reset `main`.

### 2. Supported session locations can still leak into a shared hub (Critical)

Paths:
- `packages/coding-agent/src/main.ts:585-594`
- `packages/coding-agent/src/core/session-manager.ts:870-873,1429-1449`
- `packages/coding-agent/src/opendmo/cli.ts:240-318,488-518,547-550`
- `packages/coding-agent/test/opendmo-pack-packaging.test.ts:389-391`

Evidence:
- The CLI accepts `--session-dir` and explicit session file paths (`main.ts:585-594`,
  `session-manager.ts:870-873,1429-1449`), while sync reconstructs protected directories only
  from the current environment and selected `settings.json` files (`cli.ts:240-318`). Sync has
  no record of a previous invocation's `--session-dir` override or a changed environment
  variable.
- A conversation saved with `--session-dir ~/.open-dmo/system/output/private-chat` lands
  inside the default sync scope (`cli.ts:550`); a later sync without that flag can stage and
  push the transcript.
- Unreadable or malformed `settings.json` files are silently swallowed at `cli.ts:248-250`,
  disabling dynamic protection without error.
- The existing packaging test (`opendmo-pack-packaging.test.ts:389-391`) places its custom
  directories outside `SHARED_ROOTS`, where the staging allowlist already excludes them.

Fix and test that shows it:
- Refuse session storage inside synced/shared roots (or persist protected paths independently
  of the current invocation), fail closed on unreadable settings, and detect session JSONL
  headers before staging and in outgoing history.
- Add an end-to-end CLI test that saves a real conversation under
  `<layer>/system/output/<custom-sessions>` via `--session-dir` or an env override, clears the
  override, runs `opendmo office sync`, and asserts the transcript is neither staged nor
  pushed.

### 3. Credential exclusions miss supported key and join-file names and pre-staged paths (Critical)

Paths:
- `packages/coding-agent/src/opendmo/cli.ts:184-209,303-318,1307-1314,1462-1469,1896-1906`
- `packages/coding-agent/src/opendmo/hub.ts:421-429,455-465`
- `packs/base/gitignore.template:6-14`

Evidence:
- Sync and `.gitignore` exclude `office_key`, `office_key.pub`, and `office-join.yaml`
  (`cli.ts:184-209`, `packs/base/gitignore.template:6-14`), whereas `createHub()` generates
  `office-key` and `office-key.pub` (`hub.ts:428,457`) and accepts an arbitrary `--dir`
  (`cli.ts:1896-1906`). Creating a hub inside a joined layer can place `office-key` under a
  synced `system/` path.
- `opendmo employee create --join <path>` accepts any filename (`cli.ts:1307-1314,1462-1469`).
  A credential-bearing join bundle saved as `system/output/team-join.yaml` bypasses the exact
  `office-join.yaml` check.
- The `SHARED_ROOTS` allowlist controls automatic staging only (`cli.ts:488-518`). Files
  already staged or committed outside those roots pass unless they match a separate exclusion.

Fix and test that shows it:
- Protect both `office_key*` and `office-key*` conventions, refuse `hub create --dir` inside
  a synced layer, detect SSH private keys and credential-bearing join YAML files regardless of
  filename, and enforce the shared-path allowlist on staged and outgoing commits too.
- Add installed-CLI tests covering: `hub create --dir` targeting inside a synced layer, a
  join bundle named `system/output/team-join.yaml` carrying `ssh_key`, and a pre-staged or
  pre-committed file outside `SHARED_ROOTS`.

### 4. Rejoin mutates the working installation before validating the target tree and seat (High)

Paths:
- `packages/coding-agent/src/opendmo/cli.ts:1198-1244,1266-1270`
- `packages/coding-agent/src/opendmo/layer-sync.ts:57-74`
- `packages/coding-agent/test/opendmo-join.test.ts:390-468`

Evidence:
- `syncSharedLayer()` mutates `core.sshCommand`, `origin`, and `main` (`layer-sync.ts:57-74`)
  before `resolveSeat()` validates the employee on the target roster.
- The immediate regression where a checkout failure in `syncSharedLayer()` bypassed rollback
  and left `core.sshCommand` pointing at a deleted temporary key has been mitigated by moving
  `syncSharedLayer()` inside the rollback `try/catch` (`cli.ts:1208-1229`), but rollback
  commands are still unchecked, fresh-init directories (`hadGit === false`) are not cleaned up
  on failure, and the permanent key replacement (`cli.ts:1232-1244`) is not atomic or
  rolled back if a subsequent write fails.

Fix and test that shows it:
- Validate the fetched commit tree and seat before mutating the working installation's
  `origin`, `core.sshCommand`, `HEAD`, or `office_key`. Check every rollback step and clean up
  partially initialized directories.
- Add tests covering: a same-ID rejoin where the target hub's roster no longer contains that
  employee (verifying `origin`, `core.sshCommand`, `HEAD`, and `office_key` stay intact),
  a failed fresh join leaving no partial `.git` directory, and a failure during permanent key
  replacement.

### 5. Documented interactive test launchers touch live home and agent files (High)

Paths:
- `AGENTS.md:91-102`
- `scripts/opendmo-test.sh:1-57`
- `scripts/opendmo-test.ps1:1-71`
- `packages/coding-agent/src/main.ts:570-575,763-773`
- `packages/coding-agent/src/migrations.ts:21-73,84-131`

Evidence:
- `scripts/test.sh` isolates the automated suite in a scratch `HOME`, but the documented tmux
  procedure (`AGENTS.md:91-102`) runs `scripts/opendmo-test.sh` without overriding `HOME`,
  `XDG_*`, `OPENDMO_CODING_AGENT_DIR`, or `PI_CODING_AGENT_DIR`. `--no-env` only clears a few
  API-key env vars. `scripts/opendmo-test.ps1` has the same gap.
- On startup, `main.ts:570-575,763-773` calls `runMigrations()` (`migrations.ts:21-131`),
  which can rename OAuth files (`oauth.json` to `auth.json`), rewrite `settings.json`, move
  sessions, and mutate the provider registry in the caller's live home directory.

Fix and test that shows it:
- Isolate `scripts/opendmo-test.sh` and `scripts/opendmo-test.ps1` in a scratch `HOME` with
  dedicated `XDG_*`, `OPENDMO_CODING_AGENT_*`, and `PI_CODING_AGENT_*` paths (and an isolated
  tmux server in the documented tmux command).
- Add a test that places dummy migration candidates (`oauth.json`, `settings.json`,
  `sessions/`) inside a fake caller `HOME`, runs the launcher, and asserts every file in the
  caller `HOME` is untouched (identical hashes and no `.bak` files).

### 6. Write mode (`/act`) survives conversation changes (High)

Paths:
- `packages/coding-agent/src/opendmo/extension.ts:60-72,423-429,455-463,501-524`
- `packages/coding-agent/test/opendmo-session-approvals.test.ts:89-94,141-158`
- `docs/SPEC.md:515-529`

Evidence:
- `resetSessionScopedState()` (`extension.ts:423-429`) clears remembered approvals, turn
  counters, and errors on `session_start` (`startup`, `new`, `resume`, `fork`), but leaves
  `state.mode` unchanged (`extension.ts:60-72,455-463,501-524`).
- After opting into `/act`, starting a new, resumed, or forked conversation stays in write
  mode, violating the spec (`docs/SPEC.md:515-529`) that `/act` is opt-in per session.
- The current regression test (`opendmo-session-approvals.test.ts:89-94,141-158`) forces
  `OPENDMO_MODE=act` and expects writes to reach confirmation after transitions, so it never
  verifies that a fresh interactive conversation starts read-only (`/ask`).

Fix and test that shows it:
- Reset `state.mode` to `"ask"` on `new`, `resume`, and `fork` (preserving explicit headless
  `OPENDMO_MODE` and same-session `reload` behavior).
- Add a test without `OPENDMO_MODE` set: switch to `/act`, trigger `new`, `resume`, and
  `fork`, attempt a write tool call before running `/act` again, and assert the write is
  blocked as read-only (`ask` mode).

### 7. Recorded daily activity can be dropped from the next conversation's context (High)

Paths:
- `packages/coding-agent/src/opendmo/extension.ts:125-130,142-148,327-344`
- `packages/coding-agent/src/opendmo/activity.ts:228-255`
- `packages/coding-agent/src/opendmo/tasks.ts:395-415`
- `packs/base/departments/data-governance-ndmo-compliance/agents.yaml:9-10`

Evidence:
- `buildOfficePrompt()` builds the activity filter from `employee.id` and `employee.roles`
  (capability slugs) (`extension.ts:125-130,142-148`), whereas tool execution and task
  transitions write the full agent assignment ID into `agent` (`extension.ts:331-339`,
  `tasks.ts:396-409`), such as `1200-GOVR-4105` for employee `4105` (`agents.yaml:9-10`).
- `entryRole()` (`activity.ts:228-235`) returns `entry.agent` ahead of `entry.role`, and
  `formatRecentActivity()` (`activity.ts:238-255`) filters only against `entryRole(e)` without
  checking `e.employee`. Because `1200-GOVR-4105` matches neither `"4105"` nor
  `"data-governance-manager"`, ordinary recorded tool and task activity is filtered out of
  the employee's next prompt awareness slice.

Fix and test that shows it:
- Match personal activity ownership using `entry.employee` and resolved assignment IDs, and
  handle capability-level visibility separately.
- Add a regression test using a real bundled employee/agent assignment (such as `4105` /
  `1200-GOVR-4105`): record entries through `logExecutedTool()` and `transitionTask()`, build
  the next conversation's prompt context, and assert both entries appear in the employee's
  recent activity section.

### 8. Release instructions do not verify required CI checks on the exact merge SHA (Medium)

Paths:
- `AGENTS.md:138-146`
- `docs/install.md:278-282`
- `packages/coding-agent/test/opendmo-release-script.test.ts:152-172`

Evidence:
- The release guides resolve `mergeCommit.oid` and check `package.json` version on
  `$MERGED_SHA` (`AGENTS.md:138-146`, `docs/install.md:278-282`), but never query or enforce
  successful required CI check-runs/statuses attached to `$MERGED_SHA` (nor verify the PR is
  actually `MERGED` into `main`) before tagging.
- `opendmo-release-script.test.ts:152-172` only asserts static literal substrings in the
  markdown guides; it does not test the gate logic.

Fix and test that shows it:
- Put the pre-tag verification in a small testable script (referenced by `AGENTS.md` and
  `docs/install.md`) that checks: PR state is `MERGED`, `baseRefName === "main"`,
  `mergeCommit.oid` matches the expected version, and every required check on that exact SHA
  completed with `conclusion === "SUCCESS"`, exiting non-zero otherwise.
- Add unit tests for that gate script covering an unmerged PR, wrong base branch, wrong
  version, pending/failing check on `$MERGED_SHA`, and passing checks on `$MERGED_SHA`.

### 9. Release verification must record commit-pinned baseline and candidate proof (Medium)

Paths:
- `scripts/test.sh`
- `packages/coding-agent/test/opendmo-site-license.test.ts`

Evidence:
- Prior pre-release verification runs lacked a recorded baseline test run on `main`, did not
  reproduce a failing pre-fix test for the site-license check (all 3 tests already passed
  before the doc change), and retained targeted/full test logs without recording the exact
  tested commit SHA, clean/dirty working-tree state, memory cap, and peak usage (so the log
  timestamps preceded the final commit and could not independently prove the exact release
  tree).

Fix and test that shows it:
- Before cutting the first release, run and retain both the `main` baseline suite and the
  exact release-candidate commit suite inside capped units with a scratch `HOME`, logging
  `git rev-parse HEAD`, `git status --porcelain`, unit memory limit and peak usage, and exit
  code in every log file.
- Add a verification wrapper (or release checklist check) that rejects any release evidence
  log missing a clean commit SHA matching the tagged commit, resource cap, or exit code 0.
