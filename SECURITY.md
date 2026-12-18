# Security Policy

This document describes the security model of open-dmo and where its
boundaries are. open-dmo is a fork of the pi coding agent; the engine's
trust model is inherited, and the DMO layer adds the office hub.

In general open-dmo is an agent that runs locally within the security
boundary of the user that is running it. It is the responsibility of the user
(and the deploying entity) to monitor its operations or to contain it within a
container, virtual machine, or other sandbox solution.

open-dmo treats the local user account and files writable by that account as
inside the same trust boundary as the open-dmo process itself. If an attacker
can modify files under the user's home directory, workspace, shell startup
files, environment, or open-dmo configuration (`~/.open-dmo`), they can
generally influence open-dmo or other local developer tools. Reports that
depend on such prior local write access are not security vulnerabilities
unless they demonstrate how open-dmo grants that write access or crosses an
operating-system privilege boundary.

The office hub (the git remote the office syncs) is trusted content, on the
model of a trusted repository: capabilities, expertise notes, workflows, and
templates from the hub are loaded into prompts and can steer agents. Hub
write access is office-membership; treat it accordingly. Files like
`AGENTS.md` or instructions in comments can prompt-inject any coding agent
trivially and this cannot be fully protected against.

## Reporting a Vulnerability

If you believe you found a security vulnerability in open-dmo, please report
it privately through GitHub's private vulnerability reporting: open the
**Security** tab of this repository and choose **Report a vulnerability**.

If the issue is in the vendored pi engine and reproduces on upstream pi,
please also report it upstream per
[badlogic/pi-mono](https://github.com/badlogic/pi-mono)'s security policy
(`security@earendil.com`).

Please include:

- A description of the issue and its impact
- Steps to reproduce, proof of concept, or relevant logs
- Affected package, version, commit, or configuration
- Any known mitigations

Do not open a public issue for security-sensitive reports. We will review
reports and coordinate disclosure as appropriate.

## Scope

Security issues in the distributed binaries, command-line tools, and
repository code are in scope.

## Out Of Scope

- Local code execution or sandboxing behavior (the agent intentionally does
  not have a sandbox)
- Behavior of extensions or expertise/pack content installed by the user or
  the office
- Risks from working in untrusted repositories or syncing an untrusted hub
- Risks from installing untrusted extensions, packs, packages, or tools
- Issues caused by non-trustworthy MITM proxies
- Public internet exposure of an open-dmo installation or its hub remote
- Prompt injection attacks
- Exposed secrets that are third-party/user-controlled credentials
- Reports requiring the ability to create, modify, delete, or replace files,
  directories, symlinks, environment variables, shell configuration, or other
  user-controlled local state on the target machine. This includes
  `~/.open-dmo`, workspace files, `AGENTS.md`, packs, extensions, dotfiles,
  and files synchronized through NFS, roaming profiles, or dotfile managers,
  unless the report shows how open-dmo itself grants that access.
- Issues caused by intentionally weakened user configuration
- Resource/DoS claims that require trusted local input/config
- Reports about malicious model output
- User-approved or user-initiated local actions presented as vulnerabilities

## Notes for Reporters

The most useful reports show a current, reproducible security boundary bypass
with demonstrated impact. Reports that only show expected local-agent
behavior, prompt injection, or a malicious trusted pack/extension are not
security vulnerabilities under this model.

When possible, include the exact affected path, package version or commit
SHA, configuration, and a proof of concept against the latest release or
latest `main`. For dependency reports, include evidence that the shipped
dependency is affected and that the issue is reachable through open-dmo.
