# open-dmo — Technical Specification

**Version:** 0.6 draft (Board / human-centric office model)
**Status:** Phase P7 — docs aligned to the built v2 model
**Last updated:** 2026-07-07

Companion to `PRD.md`. The PRD says what we are building. This says how.

---

## 0. The model

open-dmo runs a data-management office as software. The whole system is one
equation:

```text
employee + capability + department = agent
```

- **Employee** — a human. Listed in their home department's `employees.yaml`
  (one home department per person; ids are office-wide unique). The org chart
  lives here, on the humans: `authority` (member | lead | manager) and
  `reports_to`. Work is owned by employees, never by agents.
- **Capability** — a passive blueprint on the shelf
  (`knowledge-base/capabilities/*.yaml`): a one-paragraph `charter`, the tools
  it may use, the frameworks it cites, the templates it fills. A capability does
  nothing until an employee is paired with it.
- **Department** — a part of the office (`departments/<department>/`): Data
  Management, Data Governance, BI, and so on.
- **Agent** — a department-scoped instance of a capability, paired to an
  employee (`departments/<department>/agents.yaml`). Its `id` is any unique,
  filename-safe string the office chooses (the shipped office mints
  `<dept-code>-<TAG>-<empno>` codes like `2100-ANYL-4132`). A pure work
  assignment (person × capability); membership in a department is inferred from
  the agent rows in it. An agent helps its employee; it never starts work on its
  own.
- **Asset** — something a department owns (`departments/<department>/assets.yaml`):
  a system, dashboard, dataset, page, or a workflow the department runs. Each
  asset has exactly ONE owning employee — "who owns X" is answered here.
- **Board** — where work lives. Every task sits on the Board; `/board` is the
  product surface.

### Glossary

| Term | Meaning |
|---|---|
| Employee | A human actor (their home department's `employees.yaml`) |
| Capability | A reusable charter+tools blueprint (`knowledge-base/capabilities/*.yaml`) |
| Agent | An employee paired with a capability in a department (`agents.yaml`) |
| Department | A part of the office (`departments/<department>/`) |
| Asset | Something a department owns, with one owning employee (`assets.yaml`) |
| Authority | Department-scoped standing: member < lead < manager |
| Board | The task surface (`tasks/` rendered by `/board`) |
| Expertise | A markdown note (`knowledge-base/expertise/*.md`) loaded into a capability's prompt |

### Kernel invariants (hardcoded, not configurable)

- Agents never self-start. They read the Board and the activity log and act only
  when their paired employee asks.
- Tasks are owned by employees (or, with no owner set, sit on a department
  backlog awaiting assignment), never by agents.
- Authority is department-scoped: an employee holds their declared authority in
  their home department and plain member standing elsewhere; it is never read
  from the employee alone.
- State (`tasks/`) writes before audit (`activity/`); an audit-write failure
  rolls the state write back.
- Human approvals (`human: true` transitions) can never be stamped by an agent
  tool.
- The kernel stays office-blind: no department, capability, asset, or employee
  instance name appears in kernel code. The dummy office lives only in test
  fixtures.

Clean break: task schema v1, the old `agents/*.md` layout, and me.md v1
are invalid. There is no migration code anywhere.

---

## 1. Stack

A standalone terminal application built for DMO work. Local-first.
Auditable. Runs inside a Saudi government entity's network.

**Engine:** open-dmo is built from a fork of pi
([badlogic/pi-mono](https://github.com/badlogic/pi-mono), MIT) — a
minimal TypeScript agent harness vendored whole into this repo:
`packages/agent` (agent loop, `beforeToolCall`/`afterToolCall` hooks,
event stream), `packages/ai` (multi-provider LLM API incl. any
OpenAI-compatible endpoint via `createProvider()`), `packages/tui`
(terminal UI), `packages/coding-agent` (app shell — rebranded to the
`opendmo` package). The DMO layer is all NEW code under
`packages/coding-agent/src/opendmo/`. Every modified upstream file is
ledgered in `FORK-NOTES.md`; upstream fixes arrive only via deliberate
cherry-picks.

### 1.1 Components

- **TUI** with session history, agent picker, deliverable viewer, slash-command chat
- **Office model** — employees, capabilities, departments, agents, and assets loaded from the hub
- **Board** — every task rendered by department-graph visibility, with color overlays
- **OpenAI-API-compatible LLM client** — vLLM, Ollama, or llama.cpp server, configurable
- **Two-mode harness** (`/ask` default read-only, `/act` explicit with write tools)
- **Three-tier autonomy policy** (Guarded / Balanced / Autonomous) with destructive-action override
- **Activity log** — append-only per-user JSONL plus an `index.yaml`
- **Sync wrapper** — `opendmo office sync` wraps `git pull` and `git push` against the office-internal hub
- **Config system** with per-user files (personal layer) and synced files (shared layer)
- **Session persistence** — fresh-start by default; `/resume` for explicit re-entry

### 1.2 What it is not

- **Not a cloud product.** No hosted backend. No accounts. No telemetry.
- **Not server-side.** The binary runs on each user's laptop. The only "servers" are the LLM endpoint and the git remote — pre-existing infrastructure patterns, not custom services.
- **Not a coding tool.** No IDE integration, no LSP, no git internals exposed (the sync wrapper hides them).
- **Not a database.** open-dmo reads the user's files, writes deliverables and activity entries back. The activity log is operational state, not a system of record for entity data.

---

## 2. The `~/.open-dmo/` folder

Every piece of personalization and shared knowledge lives in one
folder. The personal layer is local-only; the synced layer is cloned
from the office-internal git remote.

```text
~/.open-dmo/
├── me.md                     # personal: identity + paired agent (loaded every session)
├── config.yaml               # personal: LLM endpoint, tier default, sync remote
├── scratch/                  # personal: WIP not ready to share
│
└── (everything below syncs via `opendmo office sync`)
    ├── departments/
    │   └── <department>/
    │       ├── department.yaml   # id, name, purpose, wip_limit
    │       ├── employees.yaml    # the humans whose home is this department (org chart)
    │       ├── agents.yaml       # employee+capability instances in this department
    │       └── assets.yaml       # what the department owns (each with one owning employee)
    ├── knowledge-base/
    │   ├── capabilities/         # the blueprints (one .yaml per capability)
    │   ├── expertise/            # markdown notes loaded into capability prompts
    │   ├── frameworks/           # framework knowledge base
    │   ├── workflows/            # named state machines (the task pipeline + domain flows)
    │   └── contacts.yaml / cross-map.yaml / domains.yaml / entity-rulings.yaml
    └── system/
        ├── entity.md             # entity context
        ├── llm.yaml              # office LLM: endpoint, model, api_key (literal or env://VAR)
        ├── admin/                # board-views.yaml (named Board views), statuses.yaml
        ├── tasks/                # the Board state (one YAML per task)
        ├── activity/             # cross-agent awareness layer (per-user JSONL + index)
        ├── templates/            # deliverable skeletons
        ├── policy.yaml           # office-owned enforcement (one per hub)
        ├── hub-manifest.yaml     # kernel-owned: which pack placed which file, at what version
        └── output/               # generated deliverables
```

### 2.1 `me.md` (personal, never synced)

```markdown
# About me
employee_id: abdullah
active_agent_id: 2100-MGMT-4101
name: Abdullah Alharbi
email: abdullah@entity.gov.sa
focus: source onboarding, pipeline reviews
language: Both
```

Loaded at every session. `employee_id` maps you to your row in your home
department's `employees.yaml`; the
agents you can pair with are COMPUTED from the hub by that id, never listed here.
`active_agent_id` is the pairing `/switch` persists, and must be one of your
computed agents.

### 2.2 `entity.md` (synced from hub, authored by the CDO or DMO Manager)

```markdown
# Our entity
Name (EN): [string]
Name (AR): [string]
Type: [ministry | authority | commission | company | university]
Size: [small | medium | large]
Sector: [string]
DMO maturity: [initial | developing | defined | managed | optimized]
Established: [year]
Team size: [int]
Applicable frameworks: [NDMO, NDI, NCA ECC-2, PDPL, DGA, ...]
Existing systems: [brief list]
```

Used by every agent to contextualize deliverables.

### 2.3 `config.yaml` (personal, never synced)

```yaml
version: 1

llm:
  provider: openai_compat
  endpoint: http://llm.internal:8000/v1
  model: gpt-oss-120b
  api_key: env://OPENDMO_LLM_KEY

sync:
  remote: git@dmo-hub.internal:open-dmo.git
  branch: main

ui:
  default_tier: guarded
  auto_resume: false
```

### 2.4 Secrets

`config.yaml` carries no secrets in plain text. `api_key:` accepts
`env://VARNAME` and resolves at runtime. When a
local LLM endpoint requires no auth, the field is omitted.

---

## 3. Capabilities and the office

### 3.1 Capabilities (the blueprints)

Each capability is a YAML file in `knowledge-base/capabilities/`. It declares its
place in the capability tree, the tools it can use in each mode, the frameworks
it cites, the templates it fills, and the expertise notes and workflows it uses. A
one-paragraph `charter` is the role prompt; anything longer belongs in an
expertise note (markdown is for expertise notes, not capabilities).

```yaml
name: data-governance-specialist
display_name: Data Governance Specialist
display_name_ar: أخصائي حوكمة البيانات

# Capability tree (prompt context only — grants no permissions)
parent: data-governance-manager
reports_to_capability: data-governance-manager

# Tools split by mode (harness enforces /ask = read-only)
tools:
  read: [filesystem.read, knowledge-base.lookup, activity.read]
  write: [filesystem.write, activity.append, email.draft]

# Destructive operations — additive on top of the tool's own flags
destructive_actions: [email.send]

# Knowledge and outputs
frameworks: [ndmo, pdpl, dga, cross-map]
templates: [governance-policy]
workflows: [classification-review]
expertise: [pdpl, data-classification]

default_tier: balanced

# One-paragraph role prompt (longer prose lives in expertise notes)
charter: >
  You are the Data Governance Specialist capability for {entity.name}.
  You help your paired employee with policies, standards, council
  preparation, NDMO alignment, and PDPL compliance. You read the Board
  and the activity log and act only when your employee asks. You never
  take work off the Board and you never start work on your own.
```

The **capability tree** is built at load from `parent`: a single root (`cdo`),
no cycles, and a missing parent is a load error. The tree is the default mental
model shown in prompts. It grants no permissions. Permissions come from the
office department files (Section 3.2).

**Expertise notes** are markdown files in `knowledge-base/expertise/`, id =
filename. A capability names them in `expertise[]`; each named note's body is
loaded into that capability's prompt from day one. A capability that names a
missing expertise note is a load error. Routing by expertise is deferred;
expertise notes are prompt context for now.

### 3.2 The office structure (the instances)

The office is the per-office layer that turns blueprints into working agents.

**Employees** — `departments/<department>/employees.yaml` (each person is
defined once, in their home department). The org chart lives here: `authority`
(member | lead | manager) is the person's rank in this, their home department,
and `reports_to` lists the employee ids they report to. Exactly one employee
per department holds `authority: manager`:

```yaml
employees:
  - id: abdullah
    name: Abdullah Alharbi
    title: Data Management Manager
    email: abdullah@entity.gov.sa
    authority: manager
    reports_to: [salem]
    status: active
```

**Department** — `departments/<department>/department.yaml`. The folder name
must equal `id`. `wip_limit` is a displayed Board pressure line, never enforced:

```yaml
id: data-management
name: Data Management
purpose: Own data architecture, data engineering, pipelines, models, and source onboarding.
wip_limit: 12
```

**Assets** — `departments/<department>/assets.yaml`. What the department owns —
a system, dashboard, dataset, page, or a workflow it runs — each with exactly
one owning employee:

```yaml
assets:
  - id: enterprise-data-catalog
    name: Enterprise Data Catalog
    type: system
    owner: abdullah
  - id: source-onboarding
    name: Source Onboarding
    type: workflow
    owner: faisal
```

`type` is free vocabulary (system, dashboard, dataset, workflow, page, ...).
`owner` names exactly one employee — "who owns X" is answered here. Asset ids
are unique office-wide.

**Agents** — `departments/<department>/agents.yaml`. Each row pairs an employee
with a capability in this department — a pure work assignment:

```yaml
agents:
  - id: 2100-MGMT-4101
    employee_id: abdullah
    capability_id: data-management-manager
    capacity: 5
    status: available
  - id: 2100-ENGR-4132
    employee_id: faisal
    capability_id: data-engineer
    capacity: 2
    status: available
```

The agent `id` is any unique, filename-safe string the office chooses (the
shipped office mints `<dept-code>-<TAG>-<empno>` codes like `2100-ANYL-4132`).
`employee_id` and `capability_id` must name existing rows, and the id is unique
office-wide. The department is the folder — membership is inferred from the
agent rows in it, never declared. `status` (available / out-of-office /
unavailable) is a manual coarse marker; workload is computed live from the
Board, not from this field.

### 3.3 Authority

**Authority** is an ordering: member < lead < manager. It lives on the employee,
in their home department (`authority` in `employees.yaml`).
`authorityIn(employee, department)` returns the employee's declared authority in
their home department and plain `member` standing in any other department they
hold an agent row in — undefined where they hold neither.
`holdsAtLeast(employee, department, level)` is the check every gated transition
uses. An employee who is a manager in one department and a member in another
gets the right answer in each — authority is never read from the employee alone,
and never travels across departments.

**Escalation is derived, never stored.** A department escalates to the home
department(s) of its manager's `reports_to`. Exactly one employee per department
holds `authority: manager`; a department with people but no manager fails to
load.

---

## 4. Knowledge base

Hand-curated YAML in `knowledge-base/`. Each framework file lists controls with
enough detail that an agent can cite them.

```yaml
framework:
  id: NDMO
  name: National Data Management Standards
  authority: SDAIA / NDMO
  version: 1.5
  total_controls: 77
  total_specifications: 191

domains:
  - id: D1
    name: Data Governance
    controls:
      - id: NDMO-DG.1
        title: Data Management Office
        description: The entity shall establish a Data Management Office.
        specifications:
          - id: NDMO-DG.1.1
            priority: P1
            text: The DMO is formally chartered with a published mandate.
```

### 4.1 The two-tier cross-framework canonical map

The intellectual moat. Two levels: **concepts** (abstract) for drafters,
**specs** (concrete) for auditors.

```yaml
concepts:
  - canonical: OPEN-DMO-GOV-001
    title: Data classification scheme exists
    summary: The entity has a documented, approved classification scheme.
    specs:
      - canonical: OPEN-DMO-GOV-001.1
        title: Number of classification levels defined
        framework_maps:
          - framework: NDMO
            id: NDMO-DC.3.1
          - framework: NCA-ECC
            id: ECC-2-3-1-1
          - framework: PDPL
            article: Art. 19
```

### 4.2 Per-entity rulings overlay

When frameworks disagree (NDMO says 4 classification levels, NCA says
5), the entity records its choice:

```yaml
rulings:
  - on: OPEN-DMO-GOV-001.1
    ruling: We adopt 5 classification levels, aligning to NCA over NDMO.
    rationale: NCA's stricter scheme covers both frameworks.
    decided_by: cdo
    decided_at: 2026-05-15
```

The cross-map loader merges baseline + entity-rulings. The rulings layer wins on
conflicts. Both are auditable. When an agent drafts a deliverable it cites via
the canonical ids; the renderer expands to every mapped framework id, including
adjustments from the entity rulings.

---

## 5. Deliverable templates

Markdown skeletons in `templates/`. Each carries frontmatter telling
the agent which KB entries to cite and which sections are required.

```markdown
---
id: governance-policy
owner: data-governance-manager
approvers: [data-governance-manager, cdo, dmo-director]
workflow: classification-review
required_sections:
  - purpose
  - scope
  - definitions
  - policy_statements
  - compliance_evidence
cites:
  framework: cross-map
  canonical_ids: [OPEN-DMO-GOV-001, OPEN-DMO-GOV-002]
---

# Data Governance Policy for {{entity.name}}

## 1. Purpose
[Agent writes]
```

`owner` names the CAPABILITY that drafts this deliverable type (legacy `agent`
alias accepted). `approvers` is the list of CAPABILITIES that may `/sign` it; a
refused sign names them.

### 5.1 Output frontmatter (sign-off)

When the agent writes a deliverable, the output file carries:

```yaml
deliverable: data-governance-policy
version: 2
status: draft
authored_by: 2100-GOVN-4110
signed_by: null
signed_at: null
content_sha: 3f9a1c2d4e5b6a70
framework_citations:
  - canonical: OPEN-DMO-GOV-001
    ndmo: NDMO-DC.3.1
    pdpl: Art. 19
```

`status` is one of draft / reviewed / signed / rejected. When the human approves,
the harness updates `status: signed`, `signed_by`, `signed_at`. Signed
deliverables stay in place; the status field is the marker.

### 5.2 Versioning + revision

Each deliverable gets its own subfolder under `output/`:

```text
output/governance-policy/
  ├── v1.md
  ├── v2.md
  └── current → v2.md
```

Three revision paths: a direct human edit (harness offers `vN+1.md` with
`authored_by: <human>`), TUI feedback (agent regenerates as `vN+1.md`), or a
formal review handed to another employee (Section 7) whose agent reads and
regenerates. Every version write and every status change appends an activity
entry.

---

## 6. The two-mode harness

### 6.1 Modes

| Mode | Default | Tools | Purpose |
|---|---|---|---|
| `/ask` | ✅ | Read-only (`*.read`) | Observe, surface, produce drafts |
| `/act` | Opt-in | Read + write | Take actions on external systems |

The harness only loads `tools.write` when the user opts into `/act` for the
session.

### 6.2 Tiers

| Tier | Confirmation behavior in `/act` |
|---|---|
| **Guarded** | Every write asks for confirmation |
| **Balanced** | First write of each action-type asks; subsequent same-type writes auto-approve until session end |
| **Autonomous** | One session-level handshake on entering `/act`; subsequent writes proceed without per-action confirmation |

### 6.3 Destructive override

Independent of tier, every action carries a `destructive: bool` computed from the
tool's own destructive list (floor) plus the capability's `destructive_actions:`
frontmatter (additive). When `destructive: true`, the harness asks for explicit
confirmation even in Autonomous, and the activity entry captures `destructive:
true`.

### 6.4 The agent loop

The loop itself is pi agent-core's (`packages/agent`). open-dmo attaches at three
seams:

1. **`beforeToolCall`** (blocking hook) → the pure decision function
   `needsConfirmation()` in `src/opendmo/policy.ts` with `{tool, mode, tier,
   seenActionTypes, destructive}`. `/ask` blocks all writes upstream (they are
   never registered); in `/act` the tier matrix applies and destructive always
   asks. The same adapter enforces the runtime caps: max 20 tool iterations per
   turn, and a second consecutive failure of the same tool stops the turn.
2. **Tool execution** — the sandboxed tools from the opendmo registry
   (`src/opendmo/tools/`). All filesystem paths resolve through
   `src/opendmo/sandbox.ts`.
3. **Event stream** — every executed tool emits into `appendActivity()`
   (`src/opendmo/activity.ts`), the single writer for all activity JSONL + the
   local index.

The system prompt is composed in one place — `src/opendmo/prompt.ts` (capability
charter + resolved expertise + department context + me + entity + knowledge-base
slice + the standing never-self-start invariant + a Board/activity awareness
slice).

---

## 7. Tasks, the Board, and the activity log

### 7.1 Task schema v2

`tasks/` on the hub is the state, one YAML per task:

```yaml
id: 20260518-abdullah-1
title: Onboard the payroll source
workflow: task
state: in-progress
owner_employee_id: faisal
department_id: data-management
capability_id: data-engineer
created_by_employee_id: abdullah
created_by_agent_id: null
created_ts: "2026-05-18T14:32:00Z"
priority: normal
due: "2026-05-25"
refs: []
meta: {}
```

`owner_employee_id` is optional: set = assigned to that person, absent = the
task sits on its department's backlog. Ids are `<YYYYMMDD>-<human-slug>-<n>`,
collision-free across un-synced clients, always keyed on the human behind the
action.

The **owning department** is the task's `department_id`. An owned task also
resolves the owner's matching agent row (owner employee + department +
capability); no match is a broken-ownership state surfaced on the Board and by
doctor, with transitions blocked except a manager reassignment.

### 7.2 Workflows and the `by:` vocabulary

`workflows/*.yaml` are named state machines (states, initial, transitions:
from/to/action/by/human, review_states). `src/opendmo/workflows.ts` is the one
decider — it validates a workflow at load and authorizes every transition. The
`by:` vocabulary, resolved against the task's owning department, is:

| `by:` term | Passes when the actor is |
|---|---|
| `assignee` | the owner employee |
| `department` | any member of the owning department |
| `lead+` | at least lead authority in the owning department |
| `manager` | at least manager authority |

Unknown `by:` terms are rejected at load. States listed in the workflow's
`review_states` are review gateways (what `/review` targets). A transition
flagged `human: true` requires a human at the keyboard and can never be stamped
by an agent tool. The shipped `task` workflow: queued → assigned → in-progress →
review → done, with review → done human-gated and `review` in `review_states`.

### 7.3 Backlog and assignment

A task can be created onto a department backlog (no owner set). The `assign`
transition sets `owner_employee_id` in one atomic write. `/take` is the
self-assign form: an employee picks up a task from their own department's
backlog.

### 7.4 The Board: visibility and color

`/board` renders the tasks visible to the current employee, computed from the
department graph (`src/opendmo/board.ts`, one annotation pass):

- **own** — tasks I own.
- **assigned_to_me / handoffs_to_me** — tasks assigned or handed to me.
- **downstream** — tasks of departments transitively escalating into a
  department where I hold lead+.
- **upstream** — the departments mine escalate to: headline counts only, no
  cards.
- **approvals** — tasks whose current state has an outgoing `human: true`
  transition I qualify for.
- **blocked / overdue** — overlays derived from the statuses vocabulary and a
  past `due`.
- **broken** — a task whose workflow or ownership does not resolve is a
  classification, not a crash; it still shows, tagged.

The view is chosen by authority: `manager_default` when the employee holds lead+
anywhere, else `employee_default`. `admin/board-views.yaml` sets each view's
`show[]` and `colors{}` (teal upstream, blue downstream, neutral own, red
blocked, amber overdue). A workload line per agent (active tasks / capacity) is
computed live.

### 7.5 Handoff

A handoff is a NEW task owned by the target employee, with new department and
capability context. `createHandoff` writes `refs: handoff-from:<src>` on the new
task and `handoff-to:<new>` on the source, and logs one `handoff` entry naming
both. The source task keeps moving through its own workflow; it is not
auto-transitioned. One task has one owner at all times.

### 7.6 A cross-employee ask

A cross-employee ask is a task created for another employee whose first
transition is `human: true` by the manager. There is no separate routing
mechanism: the manager approves it on the Board, the target's `/pending` picks it
up, and the Board and the activity log carry the whole trail.

### 7.7 Activity log

Per-user-per-day append-only JSONL files in `activity/`. Reads union them at load
time. Per-user files avoid cross-user contention; `appendActivity()` is the
single writer and handles a user's own concurrent appends (TUI, `opendmo employee log`,
an agent in `/act`).

**Required fields:** `ts`, `actor`, `action`. Transition and creation entries
also carry the employee, the nullable agent id, the owning department, from/to
states, and `human_approver` on gated moves.

```json
{"ts":"2026-05-18T14:32Z","actor":"abdullah","action":"task_created","employee":"abdullah","agent":null,"department":"data-management","task":"20260518-abdullah-1"}
```

`activity/index.yaml` is rebuilt on every `opendmo office sync` and indexes by tag,
subject, and actor. An agent's activity slice is a recent-window view of its own
and related entries (default 30 days; configurable). Undo-on-audit-failure is
preserved for create and transition. Anyone can write — agents in `/act`, humans
via `opendmo employee log <action>`, external systems via direct file append — and the
schema is validated at write time.

---

## 8. Local tools

The agent tool surface — filesystem, activity, KB, and the Board task tools.
Tools live in an in-process registry with MCP-shaped schemas; same names and
shapes an MCP server would expose, no subprocess or protocol. The engine's own
coding tools (shell, code editing) are stripped: `main.ts` forces
`noTools: "builtin"` and excludes `STRIPPED_BUILTIN_TOOLS`, so there is no shell.

| Tool | Input | Output | Destructive? |
|---|---|---|---|
| `filesystem.read` | path | file contents | No |
| `filesystem.write` | path, content | success / error | Per-path (capability may declare) |
| `filesystem.list` | path | names | No |
| `activity.read` | filters | matching entries | No |
| `activity.append` | entry | success / error | No |
| `knowledge-base.lookup` | framework, id or query | KB entry | No |
| `tasks.create` | title, owner, department, capability | task id | No (mode/tier-gated) |
| `tasks.update` | id, target state | success / error | No (human-gated moves refused) |

`EXPECTED_TOOLS` (`tools/registry.ts`) is the single source of truth the
tool-surface test asserts against.

**Sandbox:** reads anywhere under `~/.open-dmo/`; writes only to `output/`,
`activity/`, and `scratch/`; no network from tools. `tasks/` is deliberately
outside the sandbox write roots — task state mutates only through the `tasks.*`
tools and the CLI task surface.

**Staged capability, not a cap.** Later stages add DB connectors (read-only), a
DQ profiler, and email (drafts always, send is destructive). Execution arrives as
a declared-commands registry — each executable action a named, tier-gateable tool
declared by entity admins on the hub. A future raw shell would sit behind `/act`
with per-command confirmation regardless of tier, and be disable-able entity-wide
via hub config; no shell ships today.

---

## 9. CLI + TUI commands

```bash
# Launch + setup
opendmo                          # launch TUI
opendmo employee create   # join an existing office (prompts for the hub remote + your employee id)
opendmo hub create               # office-server setup: office repo + join file (+ --shared-key)
opendmo office sync                     # commit local changes, git pull + push against the hub
opendmo employee log <action> <args>      # append an activity entry from the shell
opendmo employee doctor                   # validate the office and the local join

# Headless
opendmo employee ask <agent-id> "..."     # one-shot mode, useful for CI/automation
opendmo employee agents                   # list the agents available to the current me.md
opendmo board show [--filter mine|upstream|downstream|blocked|approvals]
opendmo office show                   # office structure summary
opendmo employee switch [<agent-id>]      # show or set the paired agent
opendmo task add|list|move|handoff  # human task surface (move is the human-approval edge)
opendmo --version
```

Inside the TUI (slash commands):

```text
/ask                             # switch to ask mode (default)
/act                             # opt into act mode
/board [mine|upstream|downstream|blocked|approvals]   # the Board
/pending                         # everything awaiting MY action
/approvals                       # approvals waiting on me
/office                          # office structure summary
/switch [<agent-id>]             # show or set my paired agent
/assign <task> employee:<id>     # authority-checked assign
/take <task>                     # self-assign from my department backlog
/handoff <task> employee:<id> --department <id> --capability <id>
/review <task>                   # move into the review state
/done <task>                     # move into the terminal state (authority gate applies)
/move <task> <state>             # the human-approval edge
/sign <deliverable-id>           # sign a deliverable's current version (approver capability)
/resume                          # list previous sessions
/help
```

`/queue` and the CLI `init`/`sync`/bare-command forms are REMOVED (0.2.0 recut
to the noun-first namespaces; no aliases).

---

## 10. Project layout (source)

```text
open-dmo/  (monorepo — forked from badlogic/pi-mono)
├── README.md
├── FORK-NOTES.md              # ledger of every modified upstream file
├── LICENSE                    # AGPL-3.0-only; upstream MIT lives in THIRD-PARTY-NOTICES.md
├── docs/                      # PRD, SPEC, ARCHITECTURE, install guide; pitch/ (presentation); diagrams/ (figures)
├── packs/base/               # the bundled pack, composed onto a new hub at init
├── scripts/                   # build + install + hub setup
├── packages/
│   ├── agent/                 # pi-agent-core: loop, hooks, events (upstream, untouched)
│   ├── ai/                    # pi-ai: provider layer (upstream, untouched)
│   ├── tui/                   # pi-tui (upstream, untouched)
│   └── coding-agent/          # → the `opendmo` package (bin: opendmo)
│       ├── src/opendmo/       # THE DMO layer — all NEW code
│       │   ├── config.ts       # me.md / entity.md / config.yaml schemas + env:// resolution
│       │   ├── context.ts      # session Context (office, capabilities, expertise, admin, me)
│       │   ├── office.ts       # employees / departments / agents / assets + graphs + authority
│       │   ├── capabilities.ts # capabilities/*.yaml registry + capability tree
│       │   ├── expertise.ts    # knowledge-base/expertise/*.md loader
│       │   ├── admin.ts        # board-views.yaml + statuses.yaml loader
│       │   ├── prompt.ts       # system-prompt composition
│       │   ├── policy.ts       # resolveTier() / needsConfirmation() — pure decisions
│       │   ├── office-policy.ts # policy.yaml schema (loader only)
│       │   ├── sandbox.ts      # resolveRead()/resolveWrite() — ALL path policy
│       │   ├── activity.ts     # appendActivity() single writer + index + slice
│       │   ├── tasks.ts        # task store v2 (owner-or-backlog, backlog assign, handoff)
│       │   ├── workflows.ts    # the transition engine (by: vocabulary, gates)
│       │   ├── board.ts        # visibility buckets + color overlays + rendering
│       │   ├── commands.ts     # assign/take/review/done/handoff/switch sugar
│       │   ├── doctor.ts       # office-content checks
│       │   ├── knowledge-base.ts  # framework YAML + cross-map + rulings
│       │   ├── deliverables.ts # templates, versioning, sign-off
│       │   ├── packs.ts        # pack compose + hub manifest
│       │   └── tools/          # registry.ts + the tools
│       └── test/opendmo-*.test.ts
└── package.json               # npm workspaces
```

---

## 11. Dependencies

Minimal. Auditability matters more than convenience.

The engine is **vendored source, not a supply chain**: the fork carries pi's
packages with their pinned dependencies. The DMO layer adds **no new runtime
dependencies** — `yaml` and `typebox` already ship with the engine; `opendmo office
sync` spawns the system `git`.

Dev toolchain (upstream's own): `vitest` (tests), `biome` (lint), `tsgo`
(build), strict TypeScript. No agent-framework layers on top.

---

## 12. Testing

Runner: `vitest`. opendmo tests live in
`packages/coding-agent/test/opendmo-*.test.ts`. Pure-module tests target the
schemas, graphs, authority, engine, and rendering with no TUI and no LLM.

| Layer | Test type |
|---|---|
| Office model | Schema accept/reject per file type; graph tests (escalation cycle, no root, membership inference, lead-not-member); authority resolution incl. multi-department |
| Capabilities + expertise | Capability tree (orphan, cycle, two roots); a capability naming a missing expertise note fails |
| Modes + tiers | Confirmation triggers across tier × action-type; destructive override; policy ceiling/floor by capability |
| Workflow engine | The `by:` matrix per authority level; owner-or-backlog; atomic backlog assign; `human:` via agent tool rejected; handoff refs both ways |
| Board | Visibility matrix on the fixture office; approvals only for qualifying holders; overlays; render snapshots |
| Doctor | Each content check fires on a broken copy; a clean office is all-green; a skeleton office adds nothing |
| Activity log | JSONL append + concurrent-write safety; index; slice filtering |
| Config loader | me.md v2 (computed allowed agents); env-var resolution; sync remote |
| End-to-end | The scenario suite (`test-env/cloud/linux/office-scenarios/`) runs the office story end to end on the cloud Linux env |

---

## 13. Build and distribution

- Repo: open source on GitHub. Release binaries also go through the npm registry.
- License: AGPL-3.0-only (`LICENSE`). Upstream pi's MIT notice plus every bundled dependency license ship in `THIRD-PARTY-NOTICES.md` (regenerate with `scripts/generate-third-party-notices.mjs`).
- Release artifacts (Linux phase): two npm packages — `opendmo` (a dependency-free launcher shim + `install.sh`) and `opendmo-linux-x64` (the Bun-compiled binary + runtime assets + the bundled `packs/`, clipboard bundled) — built by `scripts/build-binaries.sh` + `scripts/build-npm-packages.mjs`. The tag workflow still stages `opendmo-linux-x64.tar.gz` + `SHA256SUMS` + scripts as a GitHub release for office-internal payload servers.
- Install (requires internet this phase): employee `npm i -g opendmo` or `curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash` (per-user under `~/.local/`, no sudo; `install.sh` pulls the platform package from the npm registry and verifies its sha512, or from an office-internal payload dir via `OPENDMO_INSTALL_URL`); server = install the binary + `opendmo hub create` (working-tree office repo + optional shared git-only key + `office-join.yaml`, no sudo); join `opendmo employee create`; verify `opendmo employee doctor`. Full guide: `docs/install.md`. Windows: `install.ps1` + `setup-hub.ps1` (deferred flow).
- Runtime dependency: a local OpenAI-API-compatible LLM endpoint (vLLM, Ollama, llama.cpp server) + system git.

---

## 14. Open technical decisions

Most were settled 2026-07-03 and 2026-07-06 — see `.agent/decisions.md`. Still
open:

- [ ] Config-merge semantics beyond the personal/shared split (later phase)
- [ ] Arabic localization strategy beyond the AR template skeleton (v1.0)
- [ ] Cryptographic signing of activity entries (if audit demands non-repudiation)
- [x] A diagrams refresh: the full set (13 plates) redrawn 2026-07-11 to the Board model in one visual language — see `diagrams/README.md`

---

## 15. Reference

- `PRD.md` — product scope
- `.agent/decisions.md` — locked build decisions

---

## 16. Architecture layer: packs, policy, workflows

Landed per `ARCHITECTURE.md` (ACCEPTED 2026-07-05) and `.agent/decisions.md`.
Where this section touches earlier behavior, this section is current.

### 16.1 Packs

`packs/base/` (+ `pack.yaml`: name, version, description) mirrors the hub layout.
Hub setup composes the bundled packs onto the new hub (`composePacks`,
`src/opendmo/packs.ts`) and writes `hub-manifest.yaml` (kernel-owned): per pack,
its version and the sha of every file it placed. Skeleton files carry the literal
`FILL-ME` sentinel; the CDO/DMO Manager fills them once at setup (`entity.md`,
`policy.yaml`, the office structure). `opendmo employee doctor` flags remaining sentinels
and bundled-vs-hub version skew.

Updates are two channels, never blurred: releases replace binary + engine +
kernel only; `opendmo hub update-packs [--yes]` applies newer bundled pack
content to the hub with a printed plan — pack-changed office-untouched files
apply, new files add, office-edited and office-deleted files are refused and
listed. Push rides `opendmo office sync --shared`.

### 16.2 Office policy (`policy.yaml`)

Office-owned, one per hub, git authority = signing. Schema
(`src/opendmo/office-policy.ts`, loader only): `tier_ceiling` / `tier_floor`
(keyed by capability id or `"*"`), `disabled_tools`, `destructive_actions`, open
`meta:`. The shipped `packs/base/policy.yaml` shows the capability keying (e.g.
`data-governance-manager: guarded`). All precedence lives in
`src/opendmo/policy.ts`: `resolveTier` clamps the paired agent's capability
default by the office floor and ceiling (personal config wins over the capability
default; the ceiling caps everything), and `needsConfirmation` unions the office
destructive additions. Tools self-classify their writes; policy code never learns
tool names.

### 16.3 Workflows as data

`workflows/*.yaml` are named state machines. `base` ships the `task` workflow
(queued → assigned → in-progress → review → done; review → done human-gated). The
domain workflows (source-onboarding, pipeline-build, classification-review, and
so on) ship as commented skeletons. The `by:` vocabulary is the v2 set
(`assignee`, `department`, `lead+`, `manager`); the task carries
`created_by_employee_id` and a nullable `created_by_agent_id`.
`src/opendmo/workflows.ts` validates and authorizes; callers write and log.

### 16.4 Tasks + the Board

`tasks/` is the state (Section 7.1); the activity log is the audit
(`task_created`, transition entries). Task state mutates through the task tools
(mode/tier-gated) and `opendmo task add|move|handoff` (the human surface);
`tasks/` sits outside the sandbox write roots. The Board renders via `/board`
(TUI) and `opendmo board show` (CLI), one renderer.

### 16.5 Deliverable-type manifests

A template's frontmatter is its manifest: `id`, `owner` (the CAPABILITY that
drafts; legacy `agent` alias), `approvers` (the CAPABILITIES that may `/sign`;
refusal names them), `workflow`, `output_path`, `required_sections`, `cites`,
`meta`. The shipped `governance-policy` template lists capability approvers
(`data-governance-manager`, `cdo`, `dmo-director`). `loadTemplates` fails loudly
per file.

### 16.6 The two-entity acceptance fixture

`test-env/entities/alpha` (stock tree, filled profile, office-edited template)
and `test-env/entities/beta` (a smaller office via `delete.list`, a `balanced`
tier ceiling, an office-added deliverable type with a tight approver chain) are
overlay dirs applied by `apply_entity` through `sync --shared`.
`test-env/cloud/linux/office-scenarios/run.sh` runs the same scenarios on either profile on
identical binaries; `test/opendmo-entities.test.ts` is the CI face, including the
generic guard (no office instance name may appear in `src/opendmo/`).

