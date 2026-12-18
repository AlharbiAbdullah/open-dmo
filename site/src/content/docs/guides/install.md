---
title: Install
description: Stand up an office hub and join it from every employee machine.
---

One office = one hub server + one binary per employee machine + one LLM endpoint.
This guide covers the first two; the LLM endpoint is whatever OpenAI-compatible
server your office already runs (vLLM, Ollama, llama.cpp). open-dmo only needs its
URL.

Installation needs internet access to download the release. The runtime stays
local-first: after install, `opendmo` talks only to your hub and your LLM
endpoint. Fully offline installation is a later phase.

Employee machines run Linux (x86_64) or Windows (x64/arm64). The hub runs on a
Linux box (`opendmo hub create`) or a Windows Server (`setup-hub.ps1`).

Downloads come from the public npm registry: `npm i -g opendmo`, or the curl
installer, which pulls the binary package and verifies its sha512. Offices
serving the release from an internal host instead point the installer at it
with `OPENDMO_INSTALL_URL=<base-url>` or `--url <base-url>`.

## What installs where

One office = three places, and only one of them gets the binary:

| Place | What lands there | What it runs |
| --- | --- | --- |
| The hub | The binary (for `opendmo hub create` and `opendmo hub doctor`), plus everything under one folder, `~/opendmo-hub/`: the office repo (`departments/`, `knowledge-base/`, `system/`), `office-join.yaml`, and (with `--shared-key`) an `office-key` | `git` and `sshd` serve the employees; the binary runs only for admin commands. No LLM. |
| Every employee machine | The binary at `~/.local/share/opendmo` with the `opendmo` wrapper on PATH; office state at `~/.open-dmo` (the synced clone plus the personal layer) | `opendmo`, talking to the hub over ssh and to the LLM over HTTP. |
| The LLM endpoint | Nothing from open-dmo | vLLM, Ollama, llama.cpp, or a hosted endpoint. |

The hub is storage, not a service: a repo employees push to and pull from.

## 1. The office server (once)

Requirements: a machine every employee can reach over ssh, with `git` and a
running `sshd`. No root needed.

On a Linux box, install the binary, then create the hub:

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash
opendmo hub create \
  --entity "Your DMO" \
  --endpoint http://llm.internal:11434/v1 \
  --model deepseek-v4-pro:cloud
```

On a Windows Server (PowerShell):

```powershell
& ([scriptblock]::Create((irm <base-url>/setup-hub.ps1))) `
    -Entity "Your DMO" -Endpoint http://llm.internal:11434/v1 -Model deepseek-v4-pro:cloud
```

Optional flags: `--api-key <key>` if your endpoint needs one, `--host <ip-or-name>`
if the auto-detected address is wrong, `--shared-key` to embed a shared office
key in the join file (without it, employees use their own git/ssh access), and
`--no-seed` to leave the repo empty for the first employee.

It creates the hub repo, seeds it from the bundled pack, and writes
`~/opendmo-hub/system/office-join.yaml` (hub URL, entity, LLM endpoint, model). Send
`office-join.yaml` to every employee.

## 2. Every employee machine

### Linux

Requirements: Ubuntu-family Linux (x86_64), `git`, `curl`. No root needed.

```bash
npm i -g opendmo
# or, without Node:
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash

opendmo employee create     # asks your employee id
opendmo employee doctor
```

Or as one run, when you already know your seat:

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash -s -- \
  --join office-join.yaml --employee <your-id> --name "Your Name"
opendmo employee doctor
```

`install.sh` downloads the `opendmo-linux-x64` package from the npm registry,
verifies its sha512 integrity, installs to `~/.local/share/opendmo`, and puts an
`opendmo` wrapper on PATH at `~/.local/bin/opendmo`. The join writes the
office key, syncs the shared layer, and writes your personal layer with the
office's LLM endpoint.

Pin a version: `... | bash -s -- --version 0.2.0`.
Office-internal payload host: `--url <base-url>` or `OPENDMO_INSTALL_URL`.

### Windows

Requirements: Windows 10/11 or Windows Server 2016+, Git for Windows
(`winget install --id Git.Git`). No admin rights needed. In PowerShell:

```powershell
irm <base-url>/install.ps1 | iex
opendmo employee create     # asks your employee id
opendmo employee doctor
```

`install.ps1` does what `install.sh` does: downloads `opendmo-windows-x64.zip` (or
arm64), verifies its checksum, installs to `%LOCALAPPDATA%\Programs\opendmo`, and
puts that directory on your user PATH.

## `opendmo employee doctor`

`doctor` verifies the four things a working member needs: git on PATH, the office
layer, hub reachability, and the LLM endpoint answering. A failing check names
itself and prints the fix; the exit code is non-zero so you can script it.

```text
git ✔ office ✔ hub ✔ llm ✔
```

## Upgrading

Run the install one-liner again (or `npm i -g opendmo@latest`); it replaces the
installed payload in place. Office data (`~/.open-dmo`) is never touched. There
is no self-update by design.

Code and content update on separate channels. Reinstalling updates the binary and
engine only. When a release also ships newer hub content, one person with hub push
rights runs `opendmo hub update-packs` (it prints the plan first, refuses anything
the office edited). Everyone else just runs `opendmo office sync`.

## Uninstalling

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash -s -- --uninstall
```

(npm installs: `npm rm -g opendmo`.) Removes the installed payload and the PATH
wrapper. `~/.open-dmo` (your office data) stays; delete it yourself if you
really mean to leave the office.

## Developing from the repo

```bash
npm install && npm run build
alias opendmo="node $(pwd)/packages/coding-agent/dist/cli.js"
```

Throwaway end-to-end offices for testing live under `test-env/`.
