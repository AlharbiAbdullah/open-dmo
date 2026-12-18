# open-dmo reference

The office model, the commands, the agent tools, and where every file lives. Installing:
[install.md](install.md). The commands each seat runs, in order: [guide.md](guide.md).

## The office model

```text
employee + capability + department = agent
```

An **employee** is a human. A **capability** is a passive blueprint on the shelf
(a prompt, its tools, the frameworks it cites). A **department** is where the work sits
(Data Governance, Data Quality, BI & Analytics, …). Pair an employee with a capability
inside a department and you get an **agent**: a working instance that helps that person. The org chart lives
on the employees (`authority: member|lead|manager`, `reports_to`); exactly one
manager per department, and escalation is derived from that chain. Each department
also owns its **assets** (`assets.yaml`, one owner per asset: a system, dashboard,
dataset, or workflow). The **Board** is where every task lives.

**Work flows on the Board.** A manager assigns a task to an employee, or the
employee takes one from the backlog. The employee's agent helps draft. The task
moves through its workflow (in-progress, review, done), with authority checks at
each gated step. A task for someone in another department is a handoff: a new linked
task in that department. `/board` shows what you own, what escalates into
departments you lead, and what is waiting on your approval.

**Awareness.** A shared activity log lets every agent know what is happening across
the DMO, without daemons, broadcasts, or background work. Awareness is consulted on
demand (`/board`, `/pending`), never pushed.

**Two interaction modes.** `/ask` is the default: read-only. `/act` is explicit
opt-in: write tools. Every action logs back to the activity stream with the
approving human and the tier in force.

**Three autonomy tiers.** **Guarded** asks before every write. **Balanced** asks
once per action-type per session. **Autonomous** acts freely after one handshake.
Destructive actions always confirm regardless of tier.

**Cross-framework canonical map.** `knowledge-base/cross-map.yaml` translates one canonical
control across NDMO, NCA, PDPL, DGA, and DAMA, in two tiers (concepts + specs).
Deliverables cite the canonical ID plus every framework's specific ID. When
frameworks disagree, the entity records its choice in `knowledge-base/entity-rulings.yaml`.

## Commands

| Command | What it does |
|---|---|
| `/board [mine\|upstream\|downstream\|blocked\|approvals]` | The task Board |
| `/pending` | Everything awaiting your action |
| `/approvals` | Approvals waiting on you |
| `/office` | Office structure summary (departments, managers, employee/agent/asset counts) |
| `/switch [<agent-id>]` | Show or set your paired agent |
| `/assign <task> employee:<id>` | Authority-checked assign |
| `/take <task>` | Self-assign from the department backlog |
| `/handoff <task> employee:<id> --department <id> --capability <id>` | Hand work to another department |
| `/review <task>` / `/done <task>` | Move into review / terminal (authority gates apply) |
| `/move <task> <state>` | The human-approval edge |
| `/sign <deliverable-id>` | Sign a deliverable's current version (approver capability) |
| `/ask` / `/act` | Switch mode |

CLI parity: `opendmo board show`, `opendmo office show`, `opendmo employee switch`, `opendmo task
add|move|handoff`, `opendmo employee agents`, `opendmo employee ask <agent-id>`, `opendmo office sync`,
`opendmo employee doctor`.

## The desktop app

The same office as an app on the employee machine, no terminal needed, Arabic-first RTL.
It holds chat with your agent (Ask/Act with approval cards and real write diffs), the
Board, deliverables and signing, activity, and the office directory. It shares `~/.open-dmo`
and the engine session store with the TUI. A conversation started in either appears in
both, and every task move goes through the same engine authority checks. Built as a
Linux AppImage from `packages/desktop` (`npm run -w packages/desktop dist`).

## Agent tools (staged, not capped)

The agent surface is a small set of sandboxed tools:
`filesystem.read/write/list`, `activity.read/append`, `knowledge-base.lookup`,
`board.show/pending`, `office.show/agents`, `tasks.list/create/update`. Filesystem
writes are confined to `output/`, `activity/`, and `scratch/`. Task state moves only
through the validated task tools (the workflow decides who may make which move), never
through raw writes. Capability grows by stage: read-only DB connectors and a DQ
profiler, then email drafts. Execution will land as a declared-commands registry, each
action a named, classifiable, tier-gated tool. A future raw shell would sit behind
`/act` with per-command confirmation, and the hub could disable it entity-wide. No
shell ships today. Destructive actions always confirm.

## What lives where

```text
~/.open-dmo/
├── me.md                     # personal: employee_id + paired agent
├── config.yaml               # personal: LLM override, tier, sync remote
├── scratch/                  # personal: WIP not ready to share
│
└── (synced from the office git hub via `opendmo office sync`)
    ├── departments/<d>/       # department.yaml + employees.yaml (the
    │                          #   department's own roster) + agents.yaml
    │                          #   + assets.yaml (one owner per asset)
    ├── knowledge-base/        # everything agents know:
    │   ├── capabilities/      #   the blueprints (one .yaml per capability)
    │   ├── expertise/         #   markdown expertise notes (the only prose)
    │   ├── frameworks/        #   framework YAML: NDMO, NDI, NCA, PDPL, DGA, …
    │   ├── workflows/         #   state machines: task pipeline + domain flows
    │   └── *.yaml             #   cross-map + rulings + domains + contacts
    └── system/                # the office's plumbing:
        ├── entity.md          #   entity context (CDO/DMO Manager fills)
        ├── llm.yaml           #   office LLM: endpoint + model (+ env:// key)
        ├── policy.yaml        #   office policy: tiers, tool gates
        ├── admin/             #   board-views.yaml + statuses.yaml
        ├── templates/         #   deliverable types (frontmatter = manifest)
        ├── activity/          #   per-user-per-day JSONL (+ index cache)
        ├── output/            #   generated deliverables (versioned)
        ├── tasks/             #   the Board's state (one YAML per task)
        └── hub-manifest.yaml  #   kernel-owned: which pack placed which file
```

The hub is composed from **packs** at setup. `packs/base` ships in every release:
the capability set, national framework knowledge base, expertise notes, templates, admin
defaults, and default workflows every Saudi DMO shares. It adds FILL-ME skeletons the
office completes once. Newer pack content arrives with releases and is applied by
`opendmo hub update-packs`: it shows a diff and never touches a file the office
edited, deleted, or filled. How the kernel stays office-blind while every office
differs: [ARCHITECTURE.md](ARCHITECTURE.md).

Personal layer never leaves the laptop. The shared layer syncs with the rest of
the office through a git remote inside the entity. CDO and DMO Manager author
the shared layer (capabilities, the office structure, knowledge base, templates); everyone
reads and contributes through their own activity files.
