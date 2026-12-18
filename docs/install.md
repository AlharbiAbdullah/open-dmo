# Installing open-dmo

One office = one hub server + one binary per employee machine + one LLM
endpoint. This guide covers the first two; the LLM endpoint is whatever
OpenAI-compatible server your office already runs (vLLM, Ollama,
llama.cpp) — open-dmo only needs its URL.

Already installed and looking for what to RUN? The day-to-day commands for
both seats are in [guide.md](guide.md).

Installation needs internet access to download the release. The runtime
stays local-first: after install, opendmo talks only to your hub and your
LLM endpoint. Fully offline installation is a later phase.

Employee machines run Linux (x86_64) or Windows (x64/arm64). The hub runs
on a Linux box (`opendmo hub create`) or a Windows Server (`setup-hub.ps1`).

Downloads come from the public npm registry by default — both the
`npm i -g opendmo` channel and the curl installer (which pulls the
`opendmo-linux-x64` package tarball and verifies its sha512). Offices that
serve the release from an internal host instead (`opendmo-linux-x64.tar.gz`
+ `SHA256SUMS` + the scripts, e.g. an air-gapped payload server) point the
installer at it with `OPENDMO_INSTALL_URL=<base-url>` or `--url <base-url>`.

## What installs where

One office = three places, and only one of them gets the binary:

| Place | What lands there | What it runs |
| --- | --- | --- |
| The hub | The binary (to run `opendmo hub create` and `opendmo hub doctor`), plus everything under one folder, `~/opendmo-hub/`: `office` (a checked-out git repo holding the whole shared office: `departments/` (each with `department.yaml`, `employees.yaml`, `agents.yaml`, `assets.yaml`), `knowledge-base/` (capabilities, expertise, frameworks, workflows), `system/` (admin, templates, activity, output, tasks, entity.md, llm.yaml, policy.yaml)), and a sibling `system/` folder (NOT synced) holding `office-join.yaml` and — only with `--shared-key` — the `office-key` keypair plus its git-only line in `authorized_keys` | `git` and `sshd` serve the employees; the binary runs only for admin commands. No LLM. |
| Every employee machine | The binary payload at `~/.local/share/opendmo` with the `opendmo` wrapper at `~/.local/bin`; office state at `~/.open-dmo`: the synced clone of the office (with the office LLM config in `system/llm.yaml`), `office_key`, and the personal layer (`me.md`, `config.yaml`, `agent/`, `scratch/`) | `opendmo`, talking to the hub over ssh and to the LLM over HTTP. |
| The LLM endpoint | Nothing from open-dmo — it is whatever OpenAI-compatible server the office already runs | vLLM, Ollama, llama.cpp, or a hosted endpoint. |

The hub is storage, not a service: a repo employees push to and pull from.
Because it keeps a checked-out working tree
(`receive.denyCurrentBranch=updateInstead`), an admin can browse and edit
the office right on the hub — pushes land while the tree is clean, and are
refused mid-edit until the admin commits. `opendmo hub create` seeds the
office from the bundled pack at setup, so the hub is usable immediately.

## 1. The office server (once, by the DMO manager or anyone with a login)

Requirements: a machine every employee can reach over ssh, with `git`
and a running `sshd`. No root needed.

On a Linux box, install the binary, then create the hub:

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash
opendmo hub create \
  --entity "Your DMO" \
  --endpoint http://llm.internal:11434/v1 \
  --model deepseek-v4-pro:cloud
```

Run interactively, `hub create` prompts for anything omitted. Optional
flags: `--api-key <key>` if your endpoint needs one, `--host <ip-or-name>`
if the auto-detected address is wrong (multi-NIC servers), `--shared-key`
to embed a shared office key in the join file (see below — without it,
employees use their own git/ssh access), `--dir <path>` for a hub home
other than `~/opendmo-hub`, and `--no-seed` to leave the office repo empty
for the first employee to seed.

On a Windows Server (PowerShell):

```powershell
& ([scriptblock]::Create((irm <base-url>/setup-hub.ps1))) `
    -Entity "Your DMO" -Endpoint http://llm.internal:11434/v1 -Model deepseek-v4-pro:cloud
```

Same optional parameters as the bash flags (`-ApiKey`, `-HubHost`). Two
Windows-specific prerequisites, both checked by the script with
instructions when missing: git's ssh-side binaries on the machine PATH
(Git for Windows, or MinGit with `mingw64\bin` added), and sshd's
`DefaultShell` set to PowerShell (git's quoting never resolves under
cmd.exe, the default).

What it does, all idempotent:

- creates the hub repo at `~/opendmo-hub/office` — a normal repo WITH a
  working tree, so the admin can `ls`, edit, and run
  `opendmo hub doctor ~/opendmo-hub/office` right there
- seeds it from the bundled pack (skip with `--no-seed`)
- writes `~/opendmo-hub/system/office-join.yaml`: hub URL, entity, LLM endpoint +
  model

Authentication is the office's choice:

- **Default (no flag):** the join file carries no credential. Each
  employee reaches the hub over the git/ssh access IT already provisioned
  on that machine. open-dmo stays out of the auth business. A rerun
  without `--shared-key` also REVOKES a previously shared office key.
- **`--shared-key`:** generates `~/opendmo-hub/system/office-key`, embeds it in
  the join file, and authorizes it GIT-ONLY (a `git-shell` forced command
  — the key can push and pull, an interactive ssh with it is refused).
  Convenience for small offices. Treat the join file like an internal
  credential; to rotate, delete `~/opendmo-hub/system/office-key*` and rerun
  with `--shared-key`.

(The Windows `setup-hub.ps1` still creates the previous layout — bare
`~/office.git`, always-embedded key; it has not caught up with this page.)

## 2. Every employee machine

### Linux

Requirements: Ubuntu-family Linux (x86_64), `git`, `curl`. No root needed.

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash
opendmo employee create     # asks only your employee id — name comes from the roster
opendmo employee doctor
```

With Node installed, `npm i -g opendmo` is equivalent (it installs a
launcher plus the `opendmo-linux-x64` binary package).

Or as one run, when you already know your seat (in pipe form there is no
terminal to prompt on, so the flag is required):

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash -s -- \
  --join office-join.yaml --employee <your-id>
opendmo employee doctor
```

`install.sh` downloads the `opendmo-linux-x64` package tarball from the
npm registry, verifies it against the registry's sha512 integrity, installs
to `~/.local/share/opendmo`, and puts an `opendmo` wrapper on PATH at
`~/.local/bin/opendmo` (a note is printed if you need a new shell for PATH
to pick it up). (unpkg.com/opendmo/install.sh mirrors the same script.)

The join writes the office key to `~/.open-dmo/office_key` (git uses
it via `core.sshCommand`; your `~/.ssh` is never touched), syncs the shared
layer (which carries the office LLM config in `system/llm.yaml`), and writes
your personal layer. The office's very first employee seeds the hub from the
bundled pack automatically.

`opendmo employee doctor` verifies the four things a working member needs: git on
PATH, the office layer, hub reachability, and the LLM endpoint answering.
A failing check names itself and prints the fix; the exit code is non-zero
so you can script it.

Pin a specific version: `... | bash -s -- --version 0.2.0`.
Office-internal payload host instead of the registry:
`OPENDMO_INSTALL_URL=<base-url> bash` or `--url <base-url>` (the host serves
`opendmo-linux-x64.tar.gz` + `SHA256SUMS`).

### Windows

Requirements: Windows 10/11 or Windows Server 2016+, Git for Windows
(`winget install --id Git.Git`). No admin rights needed. In PowerShell:

```powershell
irm <base-url>/install.ps1 | iex
opendmo employee create     # asks only your employee id — name comes from the roster
opendmo employee doctor
```

`install.ps1` does exactly what `install.sh` does: downloads
`opendmo-windows-x64.zip` (or arm64), verifies its checksum against
`SHA256SUMS`, installs to `%LOCALAPPDATA%\Programs\opendmo`, and puts that
directory on your user PATH (open a new terminal if `opendmo` is not found
in the current one).

Behavior notes specific to Windows, all handled automatically:

- The office key at `~\.open-dmo\office_key` is locked to your user with an
  ACL (`icacls`), the Windows equivalent of `chmod 600` — Windows OpenSSH
  refuses keys other users can read.
- Deliverables keep a `current` pointer next to their versions. Where
  symlinks are not permitted (they need Developer Mode or admin rights),
  opendmo writes a copy instead; versioned files stay the source of truth.

Pin a version or a host with environment variables before the one-liner:
`$env:OPENDMO_INSTALL_VERSION = 'v0.2.0'` or
`$env:OPENDMO_INSTALL_URL = '<base-url>'`.
Uninstall: `& ([scriptblock]::Create((irm <base-url>/install.ps1))) -Uninstall`.

## 3. The desktop app (installed WITH the CLI)

The office as an app — the TUI's whole surface (chat with approvals, Board,
deliverables + signing, activity, directory) without a terminal. It uses the
same `~/.open-dmo` layer and session store as the CLI.

ONE install brings both: when the release payload carries the app, the
employee one-liner (section 2) installs the CLI, the app, and a launcher
menu entry together — nobody installs twice. Open it from the application
launcher, or:

```bash
opendmo app
```

Join first (`opendmo employee create`); an unjoined machine gets a guidance
screen. Maintainers: the payload gains the app by building it before the
release cut (`npm run -w packages/desktop dist`; `build-binaries.sh` then
stages `open-dmo.AppImage` + its icon). A payload built without it stays
CLI-only and `opendmo app` says so. Repo dev build:

```bash
npm run -w packages/desktop dist        # produces packages/desktop/dist-app/open-dmo-<version>.AppImage
```

How the installer lands it (the .deb model): the AppImage is unpacked ONCE
into `~/.local/share/opendmo/app/` (no FUSE needed, faster starts), and the
launch policy is written into one generated script,
`~/.local/share/opendmo/open-dmo-app`, which both the menu entry and
`opendmo app` run.

The sandbox: Ubuntu 24.04+ blocks Chromium's unprivileged sandbox
(AppArmor user-namespace restriction), so Chromium needs its root-owned
setuid helper — the same blessing a Chrome or VS Code .deb performs during
install. The installer asks for sudo ONCE on such distros to mark
`app/chrome-sandbox` root-owned; distros without the restriction skip the
prompt entirely. If sudo is declined or unavailable, the app still installs
and runs, but WITHOUT Chromium's sandbox (the generated script sets
`ELECTRON_DISABLE_SANDBOX=1`), and the installer prints the one sudo line
that upgrades it later.

Dev note: a raw AppImage run by hand still needs `--appimage-extract-and-run`
on machines without `libfuse2`, and cannot use the setuid helper at all
(AppImage mounts are nosuid) — restricted distros lose the sandbox on that
path.

## Upgrading

Run the install one-liner again (or `npm i -g opendmo@latest`) — it
replaces the installed payload in place. Office data (`~/.open-dmo`) is
never touched. There is no self-update by design.

Code and content update on two separate channels. Reinstalling updates the
binary and engine only. When a release also ships newer hub content
(knowledge base, templates, workflows in `packs/`), ONE person with hub push
rights runs:

```bash
opendmo hub update-packs      # prints the plan first; --yes for scripts
```

It applies pack-changed files the office never touched, refuses anything
the office edited, deleted, or filled (skeletons like `entity.md` and
`policy.yaml` are never overwritten), and pushes via `opendmo office sync
--shared`. Everyone else just runs `opendmo office sync`. `opendmo employee doctor` shows
`content` version skew when the hub is behind the installed release, and
`skeletons` while office-profile files still carry FILL-ME.

## Uninstalling

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash -s -- --uninstall
```

(npm installs: `npm rm -g opendmo`.) Removes the installed payload and the
PATH wrapper. `~/.open-dmo` (your office data) stays; delete it yourself if
you really mean to leave the office.

## Trying it without a real office

The `test-env/` tree stands up throwaway offices for testing; see
`test-env/README.md` for the current environments. The active harness is
the four-layer Linux cloud env under `test-env/cloud/linux/`.

## Maintainers: cutting a release

```bash
git switch -c release/v<version>
npm run release:minor        # or release:patch / release:major
```

The script rolls `[Unreleased]` into the new version in the changelogs,
bumps all workspace versions, regenerates release artifacts, runs the full
check suite, and stops without committing, tagging, or pushing. Review the
diff (including lockfile and shrinkwrap changes), commit on the release
branch, and open a PR into `main`.

After the PR merges into `main`, resolve its exact `mergeCommit` SHA
(`MERGED_SHA="$(gh pr view <pr> -R AlharbiAbdullah/open-dmo --json mergeCommit --jq .mergeCommit.oid)"`),
verify the version on that commit, and tag and push that exact SHA
(`git fetch origin "$MERGED_SHA" && git tag v<version> "$MERGED_SHA" && git push origin v<version>`).
The tag triggers `.github/workflows/build-binaries.yml`: tests gate the build,
the payload is staged as a draft GitHub Release (it backs office-internal
payload servers), then published. Open a follow-up PR prepared with
`npm run release:next-cycle` to restore `[Unreleased]` changelog headers.
The payload's file set is owned entirely by `scripts/build-binaries.sh`.

The public npm packages are built from the same payload and smoke-tested in an
isolated scratch `HOME` (with `XDG_*`, `OPENDMO_CODING_AGENT_DIR`,
`OPENDMO_CODING_AGENT_SESSION_DIR`, `PI_CODING_AGENT_DIR`,
`PI_CODING_AGENT_SESSION_DIR`, and `npm_config_cache` pointed inside the scratch
dir) before publishing:

```bash
node scripts/build-npm-packages.mjs
npm publish packages/coding-agent/binaries/npm/opendmo-linux-x64-<v>.tgz --access public
npm publish packages/coding-agent/binaries/npm/opendmo-<v>.tgz --access public
```

Platform package first — the launcher's optionalDependency must resolve.
