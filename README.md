<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/open-dmo-logo-dark.svg">
    <img src="assets/brand/open-dmo-logo-light.svg" alt="open-dmo" width="360">
  </picture>
</h1>

Runs a Saudi government Data Management Office as software: each employee paired with a framework-aware AI agent.

Status: early version · source only, open source (AGPL-3.0-only) · no release published yet · 2026-12

> **Early version:** This is an early version and no release is published yet. Sharing an office hub is not safe for real keys and private sessions yet; see the open blockers in [TODO.md](TODO.md#before-the-first-release).

![Packs compose a git knowledge hub holding the office structure, knowledge base, tasks and deliverables. Each employee machine pulls the shared layer from the hub, pushes work and activity back, and prompts one OpenAI-compatible LLM endpoint. CI/CD builds, checks and tests the project and releases a binary on each tag.](docs/diagrams/architecture.excalidraw.svg)

## What it does

Runs a DMO's work on a task Board. Each person in the office gets an AI agent that drafts
the deliverables a DMO owns. The agents know NDMO, NDI, NCA, PDPL, DGA, SDAIA AI Ethics and
DAMA DMBOK. Humans own the work and sign off; agents help only when asked and never start
work on their own. Every action is logged with the approving human.

## How it works

`employee + capability + department = agent`: a human, a blueprint (prompt, tools,
frameworks) and the department they work in make one agent.

1. **Packs.** `packs/base` ships the capabilities, framework knowledge base, templates and
   workflows. `opendmo hub create` composes them into a new hub.
2. **Knowledge hub.** A git repo on any box employees reach over ssh: departments, knowledge
   base, tasks, activity and deliverables. Storage, not a service: no daemon.
3. **Employee machine.** The `opendmo` terminal UI or the desktop app. `/ask` reads, `/act`
   writes behind approval gates, and `opendmo office sync` pulls and pushes the shared layer.
4. **LLM endpoint.** One OpenAI-compatible endpoint per office, in `system/llm.yaml`. A local
   vLLM, Ollama or llama.cpp server keeps prompts inside the entity; a hosted one sends them out.
5. **CI/CD.** GitHub Actions builds, lints, type-checks and tests on Linux and Windows,
   and each version tag builds the release binary.

## Tech stack

![Tech stack: Node.js, npm; Git; pi, Bun, Electron, React; vLLM, Ollama; Markdown; GitHub Actions, Biome, TypeScript, Vitest](docs/diagrams/tech-stack.excalidraw.svg)

## Decisions

- **A vendored fork of pi over an npm dependency:** the engine is readable source. No
  runtime npm supply chain, which suits air gaps and government audit. Cost: the fork
  diverges by design, and upstream fixes arrive only as deliberate cherry-picks.
- **An office-blind kernel over per-office code:** one build serves every Saudi DMO office,
  and the differences live in packs and hub data. Two fictional entities run the same suite
  on identical binaries. Cost: extension points are a closed list, and a new one needs a
  recorded architecture decision.
- **A git repo as the hub over a server:** no daemons, just files loaded at prompt time.
  Cost: authority is git-level (push access and commit authorship are the record), and
  cryptographic signing is a later phase.
- **Staged tools over a full shell:** agents get sandboxed, classifiable tools that write
  only to `output/`, `activity/` and `scratch/`. Cost: no shell, database or email today.

## Run it

Needs Node.js 22.19+, git and an OpenAI-compatible LLM endpoint. No binary or npm release is
published yet; build and run from source (planned release install steps are in
[docs/install.md](docs/install.md)).

```sh
npm ci --ignore-scripts && npm run build
alias opendmo="node $(pwd)/packages/coding-agent/dist/cli.js"

# :cloud models run on Ollama's servers; name a local model to keep prompts in the entity
opendmo hub create --entity "Your DMO" --admin-id 1001 --admin-name "Your Name" \
  --endpoint http://llm.internal:11434/v1 --model deepseek-v4-pro:cloud
opendmo    # on the hub box: type your admin id to join, then the terminal UI
```

## Checks

```sh
npm run build
npm run check   # Biome, pinned deps, relative imports, shrinkwrap, types, browser smoke
npm test        # every workspace's tests (locally: ./scripts/test.sh skips the e2e tests)
(cd packages/coding-agent && npx vitest --run opendmo-)   # the DMO layer, on Windows
npm audit --omit=dev --audit-level=moderate && npm audit signatures --omit=dev
```

CI runs build, check and test, plus the DMO-layer tests on Windows, on every push and pull
request to main. The audit runs daily. Each tagged release runs build and test again.

## Layout

```
packages/   coding-agent (the opendmo app, DMO layer in src/opendmo/), agent, ai, tui, desktop
packs/      the base pack every hub is composed from
scripts/    build, release, install and check scripts
test-env/   throwaway offices for end-to-end runs
site/       the website
assets/     brand marks
docs/       install, guide, reference, architecture, diagrams
```

## Docs

- [docs/install.md](docs/install.md): installing the hub, employee machines and the desktop app.
- [docs/guide.md](docs/guide.md): the commands the hub admin and each employee run, in order.
- [docs/reference.md](docs/reference.md): the office model, slash commands, agent tools and the `.open-dmo` tree.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the kernel stays office-blind while every office differs.
- [docs/project.md](docs/project.md): why it exists, design principles, distribution, origin and brand.

## License

Copyright (C) 2026 Abdullah Alharbi.

open-dmo is free software under the GNU Affero General Public License, version 3 only ([LICENSE](LICENSE)), without any warranty. You may use, change and share it. Whoever shares a changed version, or lets people use one over a network, gives them its source under the same license.

Built on a fork of [pi](https://github.com/badlogic/pi-mono), Copyright (c) 2025 Mario Zechner, MIT. That notice and those of the bundled components are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
