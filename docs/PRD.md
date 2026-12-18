# open-dmo — Product Requirements

**Version:** 0.5 draft
**Owner:** Abdullah Alharbi
**Status:** Phase 0 — implementation started (M0, 2026-07-03)
**Last updated:** 2026-07-03

**Companions:** `SPEC.md` holds the mechanics; `.agent/decisions.md` holds the
locked build decisions. Where this PRD conflicts with them, they win.

---

## What we're building

An AI DMO office that mirrors the human one, on the model
`employee + capability + department = agent` (recut 2026-07-06; see SPEC.md).
Each person in the office is paired with a capability-backed agent inside a
department (Data Management, Data Governance, BI, …). The agent helps; the human
owns the work and signs off. Work lives on a Board; a task for someone in
another department is a handoff, and a cross-employee ask is a manager-gated Board
task.

Terminal application. Runs on each user's laptop. Reads a shared
knowledge hub (git remote inside the entity). Calls a local LLM
endpoint (vLLM or Ollama — anything OpenAI-API-compatible). No cloud,
no SaaS, no telemetry, no data leaves the entity. Free and open
source (AGPL-3.0-only).
Built from a fork of the pi agent harness (TypeScript, vendored
in-repo) — see SPEC §1.

The office is **aware** — agents share a JSONL activity log so they
know what is happening across the DMO without daemons or broadcasts.
Awareness is consulted on demand (`/pending`), never pushed.

---

## The user

**Primary.** Data specialists inside Saudi government entities running
a DMO under SDAIA's NDMO:

- Data Governance Specialists
- Data Quality Specialists
- DMO Managers
- Data Stewards

**Secondary.** CDOs of smaller entities that cannot afford a consulting engagement.

**Out of scope for v1.0.** Non-Saudi entities, private sector, non-government.

---

## The problem

Every Saudi government entity must run a DMO aligned to 300+
specifications across:

- **NDMO** (77 controls, 191 specs) — SDAIA
- **NDI** (annual maturity index) — SDAIA
- **NCA** (ECC-2, CCC, OTCC, CSCC) — National Cybersecurity Authority
- **PDPL** (32 articles + regulation) — SDAIA enforcement
- **DGA** (Digital Gov Policies V2.0, NEA) — Digital Government Authority
- **SDAIA AI Ethics** (7 principles, 4-tier risk classification)
- **DAMA DMBOK** (international reference)

Capability is uneven. Some entities run partial offices. Some hire
consultants. Most struggle with cross-department coordination — governance
needs a classification review; BI needs governance rulings on PDPL fields;
data engineering hands a cleaned source to sharing. Today this coordination
happens in meetings and emails, with context lost between handoffs.

open-dmo solves both problems: the **expert work** (drafting
deliverables aligned to all applicable frameworks) and the
**coordination work** (the Board and a cross-employee handoff with an audit
trail).

---

## v0.1 — the MVP

> Historical planning record (2026-07-03). The office model was later recut to
> `employee + capability + department = agent` with a Board (2026-07-06), so the old
> role / hierarchy / cross-role-dispatch vocabulary in the v0.1-scope,
> success-criteria, and roadmap tables that follow is superseded by SPEC.md.
> These planning tables are kept as the plan of record, not rewritten.

Ships the **full architecture** (modes, tiers, activity log, sync, the Board
and workflow engine) with **one capability producing real deliverables**. The
rest of the capability set is structurally defined as stubs.

### What's in v0.1

| Component | State |
|---|---|
| TUI (forked pi engine, TypeScript) with session history, agent picker, deliverable viewer | Full |
| `opendmo employee create` — scaffolds `~/.open-dmo/` and clones the hub | Full |
| `opendmo hub create` — scaffolds a NEW knowledge hub from the bundled packs | Full |
| `opendmo office sync` — wraps `git pull / push` against the entity-internal remote | Full |
| `me.md` accepting multi-role lists + `entity.md` | Full |
| `/ask` (default) and `/act` (explicit) modes | Full |
| Guarded / Balanced / Autonomous autonomy tiers | Full |
| Destructive-action override (always confirms regardless of tier) | Full |
| Per-user-per-day JSONL activity log + `index.yaml` | Full |
| Cross-role manager-gated dispatch flow | Full |
| Deliverable workflow (subfolder per deliverable, versioned, sign-off frontmatter, three revision paths) | Full |
| Filesystem MCP tool (read project dir, write to `output/`, `activity/`, `scratch/`) | Full |
| OpenAI-API-compatible LLM client | Full — the office sets its own endpoint |
| **Governance Specialist agent producing a real Data Governance Policy** | Full |
| CDO / DMO Manager / Quality / Architecture / Security / Steward / BI agents | Stubs — defined in `agents/`, hierarchy validated, no real deliverables yet |
| Cross-map (two-tier: concepts + specs) | Seeded with NDMO + PDPL + NCA-ECC-2 mappings |
| Supporting-departments contacts awareness (`knowledge-base/contacts.yaml`) | Full — "who do I ask in another department?" |
| `entity-rulings.yaml` | Empty, ready for the entity to populate |
| Framework KB | NDMO + NDI + NCA-ECC + PDPL + DGA + AI Ethics + DAMA |

### What's NOT in v0.1

- Other agents producing real deliverables (v0.2 onward — Compliance first, then Quality, then Security, etc.)
- Write tools beyond filesystem (DB, email send, ETL kick — v0.4+; execution ships as a declared-commands registry, with an optional hard-gated shell the entity can disable)
- Lineage answers — post-v0.1; stub schema at most
- Cryptographic signing of activity entries (v0.2+ if audit demands non-repudiation)
- Web UI (never — terminal product)
- Arabic UI (v1.0 — Arabic deliverable templates possible from day one)
- Real-time multi-user presence (never — eventual consistency via the git hub is the model)

### Success criteria

**Build-done (this repo):** every v0.1 component implemented, test suite
green, and a scripted end-to-end demo — `hub create` → `employee create` → `office sync` →
governance policy generated → signed → cross-role round-trip — passing
against an OpenAI-compatible endpoint (dev reference: Ollama Cloud,
`gpt-oss-120b`). The criteria below are the *product validation* phase
that follows the build.

**v0.1 success = honest validation, not vanity.**

- One real Saudi gov DMO specialist runs it against their real entity
- They produce a Data Governance Policy they would actually submit to their council (after edits)
- The cross-role flow is exercised at least once end-to-end (request → manager approval → dispatch → response → originator sees it)
- The activity log accumulates real entries from real work, not test data
- Publicly installable (npm registry + curl one-liner), open source under the AGPL-3.0-only

**Anti-metrics we will not chase:** GitHub stars, download counts, count of agents shipped.

---

## Post-MVP roadmap

| Version | Adds |
|---|---|
| v0.2 | Compliance agent (NDMO 191 specs checklist). Optional cryptographic signing of activity entries. |
| v0.3 | Hierarchy + config inheritance refinements on shared mount. CDO-to-intern propagation working end-to-end. |
| v0.4 | Quality agent. First non-filesystem write tool: read-only DB connection (Oracle, SQL Server, PostgreSQL). |
| v0.5 | Architecture + Security agents. First multi-agent deliverable (Security review of Governance's policy via manager flow). |
| v0.6 | BI + Steward agents. Full hierarchy visibility — CDO sees every downstream role's output. |
| v1.0 | DMO Manager + CDO agents. Full 8-agent office. Arabic UI option. Dashboards. |

---

## Non-goals

- **Not a SaaS.** No hosted version. No accounts. No telemetry.
- **Not server-side.** The binary runs on each laptop. The only "servers" are the LLM endpoint and the git remote — both pre-existing infrastructure patterns, not custom open-dmo services.
- **Not a UI tool.** CLI/TUI is the surface. A GUI is planned as an app ON the employee machine (Cursor/Claude Desktop model, design pending) — never a hub-served web page (a 2026-07-17 hub web GUI was built and reverted 2026-07-18).
- **Not a database.** open-dmo reads project files, writes deliverables and activity entries back. The activity log is operational state, not a system of record for entity data.
- **Not a replacement for political work.** Stakeholder buy-in, executive politics, council prep stay human.
- **Not vendor-locked.** LLM provider is configurable. MCP tools are pluggable.

---

## Decisions (resolved 2026-05-18)

| Decision | Resolution |
|---|---|
| Mental model | Paired AI office. Knowledge hub + binary on each laptop + LLM endpoint. Files + load-at-prompt; no daemons. |
| Multi-role humans | `me.md` carries a list of roles. User only pairs with agents matching their declared roles. |
| Hierarchy storage | Per-agent frontmatter (`reports_to:`). The tree emerges from the union of agent files. No separate hierarchy file. |
| Visibility | Managers see reports' activity. Same-role peers see each other (role-scoped). Different-role peers only via tagged `downstream:` pointers. |
| Cross-role coordination | Manager-gated dispatch. Common ancestor between requester and target authorizes. Manager *human* approves regardless of tier. |
| Two modes | `/ask` default (read-only), `/act` explicit (write tools). Agent never enters /act on its own. |
| Three tiers | Guarded / Balanced / Autonomous. Per-agent default in agent file; user's global setting in `config.yaml` overrides. |
| Destructive override | Destructive actions always confirm regardless of tier. Tool-level flag is the floor; agent can add but never subtract. |
| Activity log | Per-user-per-day JSONL files. Tiered schema (required + optional fields). `index.yaml` for fast filter. Per-user files avoid merge conflicts. |
| Write authority | Anyone can write — agents in /act, humans via `opendmo employee log`, external systems via file append. Schema validated at write. |
| Read filtering | Index-driven. Slice loaded by role visibility + downstream + recent-window cap. |
| Deliverable workflow | Subfolder per deliverable. Versioned files (v1.md, v2.md, current symlink). Sign-off via frontmatter status field. Signed deliverables stay in place. |
| Revision paths | Three: direct edit, TUI feedback, formal review file from another role (routed via manager). |
| Session continuity | Fresh start by default. `/resume` for explicit re-entry to previous session. Power users can config auto-resume. |
| Proactive surfacing | None. Awareness consulted on demand (`/pending`). |
| Strict role boundaries | A human only pairs with agents matching their `me.md` roles. No `/switch` outside the declared list. |
| LLM runtime | Any OpenAI-API-compatible local endpoint (vLLM, Ollama, llama.cpp). The office sets its own endpoint. |
| Sync mechanism | Git, wrapped behind `opendmo office sync`. Hub is a git remote inside the entity. |
| Personal vs shared | `me.md`, `config.yaml`, `scratch/` are local-only. Everything else syncs from the hub. |
| Identity (v0.1) | Trust OS user. `me.md` declares who. No cryptographic signing in v0.1. |
| License | AGPL-3.0-only (decided 2026-12-17; was a closed-source freeware EULA from 2026-07-10, MIT before). Upstream pi + bundled deps notices in THIRD-PARTY-NOTICES.md |
| GitHub org | `opendmo-sa` (national scope, not a personal project) |
| Knowledge format | Hand-curated YAML. Two-tier cross-map (concepts + specs). Entity-rulings overlay. No RAG over PDFs. |

### Added 2026-07-03 (grill session — full log in `.agent/decisions.md`)

| Decision | Resolution |
|---|---|
| Engine | Forked pi-mono (TypeScript), vendored in-repo; coding tool surface stripped; binary `opendmo`; state `~/.open-dmo/`; never touches `~/.pi/` |
| Tool capability | Staged, not capped: eight sandboxed tools v0.1 → DB read v0.4 → email v0.5; execution = declared-commands registry + optional hard-gated shell (entity-disableable) |
| Dev LLM | Ollama Cloud, reference model `gpt-oss-120b` — same OpenAI-compatible code path as a self-hosted vLLM |
| v0.1 distribution | npm install from repo (+ offline bundle for air-gap); binaries/Homebrew Phase B |
| KB scope v0.1 | Deep vertical slice: NDMO governance domains + PDPL + NCA-ECC subset deep; cross-map 10–15 concepts; other files skeletal `status: incomplete` |
| Build anchor | Independent of any one office: its infra is a deployment target, never a build dependency |

### Added 2026-07-18 (GUI direction — supersedes the 2026-07-17 hub web GUI)

| Decision | Resolution |
|---|---|
| GUI | An app on the employee machine (the Cursor / Claude Desktop model), not a webpage on the hub. The hub-served web GUI (decided 2026-07-17, built same week) was reverted 2026-07-18 before release; its implementation is parked on the `webui-v2-archive` branch (`.agent/execplan-web-gui-v1.md` is the build ledger). |
| Desktop app (v1, same day) | `packages/desktop`: Electron shell + the salvaged GUI renderer. The main process reads/writes the employee's own `~/.open-dmo` through the engine's modules (no server, no auth — the OS user IS the joined employee) and runs agent sessions as local `--mode rpc` engine children sharing the TUI's session store. Approval cards carry a structured evidence envelope (`OPENDMO_DESKTOP=1`); native notifications; Arabic-first RTL; air-gapped renderer (CSP, zero network). Linux x64 AppImage; Windows follows the deferred Windows track. Build ledger: `.agent/execplan-pending.md` (desktop app ExecPlan, 2026-07-18); decisions: `.agent/decisions-desktop-app.md`. |

---

## Parked

Most of the former parked list was settled 2026-07-03 (see the decisions
table above and `.agent/decisions.md`: distribution, KB bundling via
`seed/`, dev model, retention = keep everything, signing = v0.2+,
hierarchy merge = v0.3). Still genuinely open:

- Demo asset (mock TUI screenshot? printed sample deliverable?)
- Default LLM model in the *install guide* floor (dev reference is settled; the guide's minimum depends on entity hardware)

---

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Output quality erodes trust before v0.2 | One well-tested deliverable in v0.1. Human review every output. |
| Hallucinated framework references | Hand-curated YAML KB. Cross-map enforces consistency. Agents cite or abstain. |
| KSA data community doesn't care | Talk to 3 specialists during Phase A, not after the release. |
| Local LLM quality insufficient for policy drafting | Pilot multiple models in Month 1. Templates + KB carry structure; the model fills prose. |
| Agent in `/act` mode performs the wrong action | Tiered confirmation. Destructive actions always gated. Audit log captures every action with the approving human's ID. |
| Scope creep | Hard monthly boundaries. One agent at a time. One deliverable at a time. |
| Built-in Arabic expectation | English first; document the v1 → v2 Arabic path. Arabic deliverable templates from day one. |

---

## References

- `SPEC.md` — technical specification
- `.agent/decisions.md` — locked build decisions (2026-07-03)
