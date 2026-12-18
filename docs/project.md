# About open-dmo

Why open-dmo exists, its principles, how it ships, its forked engine, the brand, and
where the project came from.

## Why this exists

1. Every Saudi government entity must run a DMO aligned to **300+ specifications** across NDMO, NDI, NCA, PDPL, DGA, and SDAIA AI Ethics.
2. Capability is uneven; smaller entities lack specialists.
3. The specialist work (drafting deliverables, mapping controls, generating evidence) is structured and well-suited to expert agents.
4. The DMO's *coordination* problem (cross-employee handoffs) is well-suited to a Board plus a shared activity log, without a real-time broadcast bus.
5. Existing DMO tooling is SaaS. Nothing is local-first, free, and auditable by government IT.

## Design principles

- **Local-first.** Built to run on a local LLM endpoint (vLLM, Ollama, llama.cpp) with no public internet at runtime. A hosted endpoint also works; that choice is the office's, made once in `system/llm.yaml`.
- **Air-gap friendly runtime.** Sync uses an entity-internal git remote; the engine is vendored source, not a supply chain. Installation currently needs internet to download the release; a fully offline install path is a named later phase.
- **Auditable.** Markdown config, YAML knowledge base, JSONL activity log: everything the office produces is plain text on the entity's own disks. Every action is logged with the approving human's ID and the tier in force.
- **File-based throughout.** No daemon, no central service, no multi-user state on a server. Just files + load-at-prompt-time.
- **Minimal dependencies.** A vendored minimal engine + an LLM endpoint + a git remote. The DMO layer adds no new runtime dependencies.
- **Office-blind by default, extensible per office.** Kernel code never names a capability, department, framework, or entity: the office profile (packs + hub edits: `knowledge-base/`, `departments/`, `system/templates/`, `system/policy.yaml`) is data. Two fictional entities with different office structures and policies run the same binaries in the test suite to keep this true. Full design: [ARCHITECTURE.md](ARCHITECTURE.md).
- **One office done well.** One model, one pattern. Every release closes before the next one starts.

## Distribution

- Now: the public npm registry hosts both channels: `npm i -g opendmo` (launcher + `opendmo-linux-x64` binary package) and `curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash`. The npm packages hold the compiled binary; the source is in this repository. Tag-driven GitHub Releases also produce `opendmo-linux-x64.tar.gz` + `SHA256SUMS` + scripts for office-internal payload servers (`OPENDMO_INSTALL_URL`). Install requires internet; runtime stays local-first.
- Later phases: macOS/Windows packages, fully offline (air-gapped) install.
- Open source under the AGPL-3.0-only (see [LICENSE](../LICENSE)). National contribution.

## Built from a forked engine

open-dmo is built from a fork of **pi** ([badlogic/pi-mono](https://github.com/badlogic/pi-mono),
MIT), a minimal TypeScript agent harness. The whole engine is vendored in this
repo. It holds the agent loop + hooks (`packages/agent`), a multi-provider LLM API
including any OpenAI-compatible endpoint (`packages/ai`), the terminal UI (`packages/tui`),
and the app shell (`packages/coding-agent`, rebranded to `opendmo`).

The fork strips the coding-agent tool surface: no shell, no code editing on the
agent surface. It adds the DMO layer: the office model (employees, capabilities,
departments, agents, assets), the Board and workflow engine, modes and tiers. The layer
also holds the activity log, the framework knowledge base, the deliverable lifecycle,
and hub sync. Upstream fixes are cherry-picked deliberately; every modified upstream
file is ledgered in [FORK-NOTES.md](../FORK-NOTES.md).

`opendmo` keeps its state in `~/.open-dmo/` and never reads or writes `~/.pi/`:
it coexists cleanly with a personal pi install.

## Brand

The mark: a solid bowl (the human) beside an open stem (the agent), both on one
baseline. The circle pushes the seam over, and its fall is drawn in thin grey
lines that fade as they drop: open-dmo knocks tasks down. The wordmark is always
exactly `open-dmo`, set in the system mono.

| Asset | Auto (adapts) | Light backgrounds | Dark backgrounds |
| --- | --- | --- | --- |
| Mark | `assets/brand/open-dmo-mark.svg` | `assets/brand/open-dmo-mark-light.svg` | `assets/brand/open-dmo-mark-dark.svg` |
| Lockup | `assets/brand/open-dmo-logo.svg` | `assets/brand/open-dmo-logo-light.svg` | `assets/brand/open-dmo-logo-dark.svg` |

The auto files switch ink with `prefers-color-scheme`; the light/dark files are
fixed-ink (`#0c0c0c` / `#f2f2f2`) for contexts that ignore media queries.
`site/src/assets/` holds build-local copies for the website; update both when
the mark changes.

## Origin

open-dmo started as an idea note: two months and ~2000 lines of original research,
agent design, capability mapping and market landscape. It became a project on
2026-04-08 and moved to this repo on 2026-07-03. The 2026-05-18
design session crystallized the activity log + modes + tiers. The 2026-07-03
decision session locked the build: fork pi, staged tools, Ollama Cloud as the
development model. The 2026-07-06 remodel turned the office into the
`employee + capability + department = agent` Board model. See `.agent/decisions.md`
for the full decision trail.

## Project documents

- [PRD.md](PRD.md): product scope.
- [SPEC.md](SPEC.md): technical specification (the built v2 model).
- [ARCHITECTURE.md](ARCHITECTURE.md): how the kernel stays office-blind while offices differ.
- `.agent/decisions.md`: locked build decisions; `.agent/execplan-pending.md`: the execution plan.
- [diagrams/](diagrams/): the plate set, 12 SVG figures in one brand-derived visual language, redrawn to the Board model 2026-07-11.
