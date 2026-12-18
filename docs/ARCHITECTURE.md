# open-dmo Architecture

> How open-dmo stays generic for every DMO office, and extends per office
> without touching core code.

Status: **ACCEPTED 2026-07-05.** The generic-by-default rulings live at
`.agent/decisions-architecture.md`; the 2026-07-06 employee/agent remodel
(the `employee + capability + department = agent` model, the Board) is locked at
`.agent/decisions.md`. Companion to `PRD.md` (product scope) and `SPEC.md`
(the build spec). `SPEC.md` describes mechanics; this file sets the rules that
keep the system extensible as offices diverge. On conflict about built behavior,
`SPEC.md` wins. On conflict about where a new capability lands, this file wins.

---

## 1. Problem

Every DMO office is different: office structure, office dynamics, business
domain, headcount, maturity, governance model, escalation lines, required
workflows, data ownership model, internal policies and standards. Some
government entities run a single centralized DMO. Others run a federated set of
DMO offices escalating to one main office.

open-dmo must work for most offices out of the box, and absorb every one of
those differences as configuration on the office hub, never as code edits,
per-office forks, or `if (office === ...)` branches.

The product targets the Saudi government only (ruling 2026-07-05). Generic
therefore means: works for every Saudi DMO office out of the box, from a
centralized office to a federated one. It does not mean
country-neutral positioning; the story stays Saudi-first everywhere.

## 2. Prime directive

We forked pi because its architecture separates a generic engine from the
things composed on top of it. open-dmo applies the same move twice more:

1. **pi** keeps the agent harness generic. The coding assistant is one
   composition of it; opendmo is another.
2. **The DMO kernel** keeps DMO *mechanics* generic (pairing, modes, tiers,
   activity, the Board and workflow engine, deliverable lifecycle, knowledge
   engine, policy engine). It ships as one engine extension plus ledgered seams.
3. **Each office** keeps the kernel untouched. Office *reality* (capabilities,
   office structure, frameworks, templates, workflows, policies) arrives as data
   on its hub, composed from packs plus local edits.

The test for every future change:

> **Code knows what a capability, framework, workflow, or policy IS.
> Only the hub knows which ones exist.**

If a change makes kernel code name a specific capability, framework, department,
domain, or country, it lands in the wrong layer. Move it to a pack.

Saudi-only does not soften this. Saudi is a fact about packs, templates,
and docs; the kernel never learns it. Bilingual Arabic support is a
first-class kernel feature, not a country conditional.

## 3. Layers

```text
L3  personal   ~/.open-dmo/: me.md, config.yaml, scratch/     never syncs
L2  office     hub content (git): departments/,               ALL office variance
    profile    knowledge-base/ (capabilities, expertise,      lives here
               frameworks, workflows), system/ (entity.md,
               admin, templates, policy.yaml, tasks, activity)
L1  DMO        src/opendmo/: pairing, modes, tiers, activity,  office-blind
    kernel     the Board + workflow engine, deliverables, KB   mechanics only
               engine, policy engine, sandbox, sync, packs
L0  engine     vendored pi: agent loop, providers, TUI,       touched only at
               extension API                                  ledgered seams
```

Dependency rules:

- Dependencies point strictly downward. L2 is pure data: it depends on
  nothing and executes nothing (one governed exception, section 5.7).
- L1 reaches L0 only through the extension API (`extension.ts`) and the
  minimal caller-level seams ledgered in `FORK-NOTES.md`. No other upstream
  file is touched. This keeps cherry-picks cheap and the engine replaceable.
- L1 consumes L2 through schemas (typebox), never through known filenames or
  known instance names. Loaders discover content (`readdir`), validate shape,
  and reject bad files loudly at load time, not mid-session.
- L3 overrides presentation and personal defaults only. It can never widen
  what policy allows (section 8).

This is not aspiration; the code already behaves this way in the places that
matter most. `office.ts` discovers any `departments/*` and derives escalation
from each department manager's `reports_to`; `capabilities.ts` discovers any
`capabilities/*.yaml` and builds the capability tree from `parent`: the shipped
capability set and office structure are facts about the pack, not about
the code. `knowledge-base.ts` discovers any `knowledge-base/*.yaml`: NDMO and PDPL are facts
about the pack too.

## 4. Where each office difference is absorbed

Every axis of variance from section 1 has exactly one home. When a request
arrives ("our office needs X"), this table says where X goes.

| Office difference | Absorbed by | Artifact on the hub |
|---|---|---|
| Office structure | office layer | `departments/<d>/{department,employees,agents,assets}.yaml` |
| Office dynamics, culture | prompt surface | `entity.md`, capability bodies |
| Business domain | knowledge + templates | `knowledge-base/*.yaml`, `templates/` (via packs) |
| Number of employees | pairing model | per-department `employees.yaml` + `agents.yaml`; many humans may share a capability |
| Level of maturity | pack selection + tiers | which packs are installed, `policy.yaml` tier floors |
| Governance model | policy + workflows | `policy.yaml`, `workflows/*.yaml`, `knowledge-base/entity-rulings.yaml` |
| Escalation lines | derived escalation + topology | managers' `reports_to` in `employees.yaml`, hub federation (section 7) |
| Required workflows | workflow definitions | `workflows/*.yaml` |
| Data ownership model | domain registry | `knowledge-base/domains.yaml` (owner + steward per data domain) |
| Internal policies, standards | KB overlay + policy | entity KB files, `entity-rulings.yaml`, `policy.yaml` |
| Centralized vs federated | hub topology | git remotes + office scoping, zero new infrastructure |

## 5. Extension points

The full set. Each has a mechanism, an author, and a guardrail. Anything not
on this list extends nothing; adding a tenth extension point is an
architecture decision, recorded here first.

### 5.1 Capabilities and the office structure — `knowledge-base/capabilities/` + `departments/`

- **Mechanism:** one YAML file per capability (`capabilities/*.yaml`):
  structured wiring (name, bilingual display names, `parent`,
  `reports_to_capability`, tools by mode, destructive additions, frameworks,
  templates, `workflows`, `expertise`, default tier) plus a one-paragraph
  `charter` role prompt; longer prose lives in expertise notes.
  The office structure (`departments/<d>/{department,employees,agents,
  assets}.yaml`) carries the org chart on the employees themselves
  (`authority: member|lead|manager`, `reports_to`), pairs employees with
  capabilities into agent rows, and names what each department owns as assets
  (each asset has exactly one owning employee). The capability tree is the
  union of `parent` fields, single-rooted, acyclic, validated at load.
  Escalation is DERIVED, never stored: a department escalates to the home
  department(s) of its manager's `reports_to`. Membership in a department is
  INFERRED from its agent rows.
- **Author:** CDO / DMO Manager.
- **Guardrail:** schema validation; duplicate ids, cycles, and dangling
  references rejected. Offices add, remove, rename, and re-parent capabilities
  and restructure the office freely. The kernel never names a capability, a
  department, or an employee. The capability tree is prompt context; permissions
  are department-scoped authority in the office files.

### 5.2 Knowledge — `knowledge-base/*.yaml`

- **Mechanism:** every YAML file in `knowledge-base/frameworks/` is a framework
  namespace, auto-discovered; the office-specific maps stay at the
  `knowledge-base/` root. `cross-map.yaml` relates controls across namespaces;
  `entity-rulings.yaml` overlays the office's choices where frameworks
  disagree. A framework is a data shape, not a code concept.
- **Author:** packs for national/international frameworks; the office for
  internal standards and rulings.
- **Guardrail:** entries carry stable IDs; rulings reference IDs, never
  restate text. Rulings win over pack content at lookup time.

### 5.3 Deliverables — `templates/` + type manifest

- **Mechanism:** each deliverable type is one template file whose YAML
  frontmatter is its manifest (id, owning capability, approver capabilities,
  workflow ref, output path pattern): one file per type, no cross-file sync.
  The kernel owns the lifecycle: draft,
  revise, sign, version. Types are data.
- **Author:** packs ship standard deliverables; offices add their own.
- **Guardrail:** sign-off frontmatter is kernel-owned and append-only. `owner`
  and `approvers` are capability ids.

### 5.4 Workflows — `workflows/*.yaml`

- **Mechanism:** named state machines: states, transitions, and who may
  transition, expressed with the `by:` vocabulary (`assignee`, `department`,
  `lead+`, `manager`) resolved against the task's owning department,
  plus a `human: true` gate. The Board (`/board`) is a view over workflow
  state; tasks enter from agents or humans and flow by these rules. Task state
  lives in `tasks/` on the hub, one file per task; every transition also logs
  to activity. Activity is the audit trail, `tasks/` is the state, the Board is
  a view.
- **Author:** the base pack ships the `task` default (queued, assigned,
  in-progress, review, done; review → done human-gated) plus domain workflow
  skeletons. Offices edit or add.
- **Guardrail:** the kernel executes transitions and records each one in the
  activity log; it never hardcodes a flow. A cross-employee ask is a task whose
  first transition is manager-gated, not a separate mechanism.

### 5.5 Policy — `policy.yaml`

- **Mechanism:** one office-level file the kernel's policy engine evaluates.
  The implemented schema (`office-policy.ts`) is `tier_ceiling` / `tier_floor`
  (keyed by capability id or `"*"`), `disabled_tools` (entity-wide tool
  disable), `destructive_actions` (the office destructive additions), and an
  open `meta:`. Shell on/off rides the declared-commands registry (§5.6) and
  hash-pinning behavior packs rides §5.7 — both land in `policy.yaml` when those
  extension points ship.
- **Author:** CDO signs it; the hub distributes it. Signing means git
  authority today: hub push access and commit authorship are the record.
  Cryptographic signatures are a later phase, next to air-gapped install.
- **Guardrail:** exactly one office-owned `policy.yaml` exists: packs ship
  defaults that compose once at hub setup, then the file belongs to the
  office. Policy only restricts, never grants beyond kernel defaults.
  Personal config may be stricter than policy, never looser.

### 5.6 Tools and connectors — declared-commands registry

- **Mechanism:** the staged tool surface (README: DB connectors, email drafts)
  lands as manifest-declared tools: name, classification
  (read/write/destructive), parameters, transport. New connectors are new
  manifest entries binding to a small set of kernel transports (subprocess,
  HTTP, DB driver), not new kernel code paths.
- **Author:** packs; office IT for entity-internal systems.
- **Guardrail:** every tool passes the same mode/tier/policy gate in
  `extension.ts`; classification is declared, confirmation is enforced by
  the kernel, execution is logged to activity.

### 5.7 Behavior packs — governed pi extensions

The single escape hatch for offices whose needs exceed data. pi already has
an extension mechanism; open-dmo reuses it rather than inventing one.

- **Mechanism:** a pack may ship a pi extension (registerTool,
  registerCommand, event handlers) that loads from the hub.
- **Guardrail:** OFF by default. Loads only if `policy.yaml` pins the pack's
  exact content hash, signed by the CDO. No network fetch, no auto-update:
  the hub's git history is the audit trail. This is the only place L2 code
  executes, and it runs behind the same tool gates as everything else.
  Pinning authority is git authority, same as policy itself. Designed, not
  scheduled: this ships only when a real office need exceeds data.

### 5.8 Prompt surface — `entity.md`, capability bodies, `me.md`

- **Mechanism:** system-prompt composition (`prompt.ts`) renders office
  context, the paired capability, the employee's department (standing, manager,
  derived escalation), personal
  identity, the activity slice, and the KB slice. All prose is data;
  composition order is kernel-owned.
- **Guardrail:** budgeted slices (activity limit, KB slice per capability) so
  prompt size stays bounded as offices grow.

### 5.9 Board views and vocabulary — `admin/`

- **Mechanism:** `admin/board-views.yaml` names Board views (`show[]` buckets,
  `colors{}`), and `admin/statuses.yaml` holds the task overlay vocabulary
  (blocked, needs-approval, overdue, escalated, waiting-for-input) plus the
  agent coarse statuses. Views and vocabulary are data the Board renders.
- **Author:** packs ship defaults (`manager_default`, `employee_default`);
  offices adjust.
- **Guardrail:** overlays are DERIVED (from `due`, human gates, state-name
  match), never stored; a missing view falls back to a kernel default.

## 6. Packs: generic by default

`seed/` became the pack layer. A pack is a directory mirroring hub layout
(`departments/`, `knowledge-base/`, `system/`) plus `pack.yaml` (name,
version, description,
depends). Hub setup composes the selected packs in order; later packs and office
edits win file-by-file. Composition happens once at the hub: clients sync one
flat tree and need no pack awareness at runtime. Offices remove content the
git-native way: delete the file on the hub. No tombstone mechanism.

One pack ships now:

```text
packs/
└── base/    the Saudi DMO office: the capability set (40), national framework
             KB (NDMO, NDI, NCA, PDPL, DGA, SDAIA), cross-map, deliverable
             templates, default + skeleton workflows, admin defaults, policy
             defaults, and a filled 13-department office structure (91
             placeholder seats) plus the admin department
```

`base` is the product default: what every Saudi DMO office shares. Future
packs are sector overlays (health, finance, municipal) reusing the same
machinery. There is no country-neutral content pack, because there is no
country-neutral customer.

Inside `base`, two kinds of files:

- **Filled** (shipped complete): national framework KB, cross-map, the
  capability definitions, expertise notes, deliverable templates, admin
  defaults, and the 13-department office structure (91 placeholder seats
  offices replace with their own roster).
- **Skeleton** (entity truth, shipped as commented examples): `entity.md`,
  `policy.yaml`, domain workflows, contacts, the data-domain registry
  (`knowledge-base/domains.yaml`). The CDO or DMO Manager fills these once at hub setup;
  `opendmo employee doctor` flags unfilled skeletons; employees never author the shared
  layer.

Maturity becomes configuration: a young office runs `base` skeletons with
guarded tiers and a few deliverable types; a mature office layers sector
packs, autonomous tiers for low-risk capabilities, and connector manifests.

### 6.1 Updates: two channels, never blurred

1. Release updates replace the binary, engine, and kernel. They never touch
   hub content.
2. Shared hub content updates only through an explicit hub-side command:
   packs travel inside the release artifact (release-coupled, one checksum,
   no separate KB distribution), the command shows a diff, applies newer
   pack versions, and refuses files the office has edited. The hub records
   installed pack versions. The tool never fetches the network itself.
3. Entity-filled skeletons are never touched by any update path.
4. `opendmo employee doctor` reports version skew between binary and hub content.

## 7. Centralized and federated topologies

The unit of deployment is the hub. Topology is a property of git remotes,
not of the kernel. No daemons, no new services, in both models.

**Centralized (today):** one entity, one hub, one office structure. Unchanged.

**Federated:** each sub-office runs its own hub with its own office structure,
policies, and activity. The main office's hub is added as an `upstream`
remote. Sync moves a *scoped subset* in each direction:

- **Down (authority):** KB packs, cross-map, rulings, templates, policy
  baselines. The center publishes; sub-offices inherit and may only tighten.
- **Up (accountability):** rollups: deliverable status, signed outputs,
  activity digests, compliance evidence. Raw day-to-day activity stays in
  the sub-office; people's working noise is not the center's business.

Office model: the derived escalation graph stays single-rooted *per office*.
Federation adds an optional `office:` scope to identity and one bridge rule:
a sub-office root department may escalate to `main/<department>`. Cross-office
escalation always travels root-to-root (sub-DMO manager to main-DMO manager),
so every escalation between offices takes one path. Inside one office,
nothing changes; a centralized office never sees the concept.

The design covers one office or several. Federation is scheduled: it is the
phase right after the office re-provision and sustained run prove the
extension surface. This phase builds none of it (ruling 2026-07-05, option
(a)): no scope fields, no sync filters. The design above is the commitment,
shown as design plus roadmap, and every decision must keep it cheap: it stays
additive (an optional scope field, a sync filter, one bridge rule in the
office graph builder).

## 8. Configuration precedence

One resolution chain, implemented once in the kernel, documented here:

```text
kernel defaults  <  pack defaults  <  office hub  <  capability config  <  personal config
                                      (policy.yaml may FLOOR any level below it)
```

- Later layers override earlier ones for preferences (language, tier within
  allowed range, UI).
- `policy.yaml` sets floors and ceilings that later layers cannot cross:
  personal config can pick guarded where balanced is allowed, never
  autonomous where balanced is the ceiling. Destructive confirmation can
  never be configured away, by anyone.

## 9. Data model flexibility

The kernel validates what it consumes and preserves what it does not
recognize:

- Every schema (capability config, office record, KB entry, activity
  entry, deliverable manifest, workflow, task) allows an optional open `meta:`
  block. Unknown keys under `meta:` pass through loaders untouched and render
  into prompts where relevant. Offices attach their own structure without
  schema changes.
- Activity entries already carry free `tags`; that stays the extension
  vector for querying and filtering office-specific events.
- IDs are the contract: KB control IDs, deliverable IDs, activity refs,
  workflow names, capability and agent ids. Text can be rewritten per office;
  IDs are stable so cross-map, rulings, task refs, and rollups survive local
  edits.
- Files stay the database. The format contract: YAML for structured
  registries (kb, config, policy, workflows, capabilities, task files, office
  records, manifests), markdown with YAML frontmatter for prose-bearing
  artifacts (templates, entity.md, me.md), JSONL for append-only streams
  (activity). Anything new and structured defaults to YAML; prose never moves
  into YAML strings, or git diffs stop being reviewable. No embedded DB until a
  measured limit forces one, and then only as a local cache (activity
  indexing already follows this pattern).

## 10. Rules that keep this clean

The anti-spaghetti constraints. Review every PR against these:

1. **One seam.** The DMO layer meets the engine in `extension.ts` plus the
   ledgered `main.ts`/`cli.ts` touches. New engine needs go through the
   extension API first; a new seam requires a `FORK-NOTES.md` entry and a
   reason the API could not do it.
2. **No instance names in the kernel.** Kernel code never string-matches a
   capability, framework, template, workflow, department, or office name.
   Grep-able rule.
3. **No office conditionals.** `if (entity === ...)`, `if (country === ...)`
   and equivalents are banned in all layers.
4. **Additive extensions, restrictive policy.** Packs and offices may add
   capabilities, knowledge, templates, workflows, tools. Only `policy.yaml`
   may restrict. Nothing in L2 may widen kernel safety defaults.
5. **Schema at the boundary.** Every file the kernel reads has a typebox
   schema, validation at load, loud failure with the file path.
6. **Capability = schema + instances.** Every new mechanic lands as a
   kernel schema/mechanic plus pack instances. If a mechanic only makes
   sense for one office, it is pack content by definition.
7. **The engine stays vendored, not owned.** Prefer new files under
   `src/opendmo/`; cherry-pick upstream deliberately; keep the ledger
   honest.

## 11. Gap between today and this architecture

Honest delta in dependency order. The generic-arch phase (2026-07-05) closed
gaps 1-4; the 2026-07-06 employee/agent remodel recut the earlier
per-position definitions into capabilities + the office structure and replaced
the old manager-gated cross-employee flow with a Board task.

| # | Gap | Change | Status |
|---|---|---|---|
| 1 | `seed/` was not a pack | recut as `packs/base` (filled + skeleton split); `hub create` composes packs; hub-side pack-update command | DONE |
| 2 | policy lived in code | `policy.yaml` on the hub; policy engine reads it; git authority | DONE |
| 3 | workflows were implicit | `workflows/*.yaml` + kernel engine; `tasks/` store; the Board view | DONE |
| 4 | deliverable types were template-only | frontmatter manifest per template (owner + approver capabilities, workflow ref) | DONE |
| 5 | tools are eight hardcoded definitions | declared-commands registry; manifests + kernel transports | OUT: roadmap |
| 6 | no governed behavior extension | hash-pinned pack extensions behind `policy.yaml` | OUT: designed, not scheduled |
| 7 | single-office only | `office:` scope + sync filters + root bridge | OUT: the phase after the sustained run |

The acceptance bar for the DONE items: two fictional Saudi entities with
different office structures, different policies, and office-level template
edits pass the scenario suite (`test-env/cloud/linux/office-scenarios/`) on identical
binaries, zero code differences. The second entity profile is a permanent test
fixture. Hub layout and file formats stay freely breakable until first real
deployment: no migration code.

## 12. Non-goals

- **No plugin marketplace, no runtime downloads.** Packs arrive by git and
  policy pinning. Air-gap stays real.
- **No second content channel.** KB and pack updates ride the release
  artifact; there is no separately versioned KB distribution.
- **No central server, no daemons.** The hub is a git remote plus seeded
  content, not a service. Federation is git topology. (The desktop app needs
  no exception: it is a local client on the employee machine — same layer,
  same engine, same sync path as the TUI.)
- **No multi-tenancy in one hub.** One office, one hub; federation composes
  hubs instead of complicating one.
- **No abstract "platform" layer beyond the nine extension points.**
  Extension points are added deliberately, here, or not at all.
- **No per-office code forks.** If an office needs a fork, this architecture
  has failed; file the gap against section 5.
