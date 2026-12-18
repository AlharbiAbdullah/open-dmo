# Office scenarios: the day-to-day operation

One hundred slices of office life, written as prose you walk by hand on the
live office. Each one shows a piece of work appearing, landing on the Board,
and being moved by the people who own it — and each one exercises a specific
rule of the remodeled office: the org chart lives on employees, agents are
pure work assignments, assets have exactly one owner, the backlog is an
ownerless task, escalation is derived from managers' `reports_to`, and every
refusal names the rule it enforces.

They run on the **shipped 13-department office alone** (Layer 1) — no dummy
cast, no extra data. The shipped roster (employees `4101`–`4191`; per
department one manager, one lead, one senior, two mids, two juniors) is the
cast, and across the hundred scenarios every one of the 91 seats does real
work.

The suite runs in six parts:

- **Part I. The ground rules (1–20)** — one scenario per core rule, the
  original protocol.
- **Part II. The value chain in motion (21–36)** — cross-department pipeline
  flows, source to dashboard.
- **Part III. Governance, privacy, and protection (37–52)** — compliance,
  policy, classification, stewardship.
- **Part IV. The edges of the law (53–68)** — authority boundaries and the
  refusals that name their rules.
- **Part V. The outward and structural faces (69–84)** — sharing, open data,
  master data, architecture.
- **Part VI. The office at full scale (85–100)** — whole-office days, races,
  org change, failure modes.

## Setting the stage

Provision the hub (`../hub-installation/provision.sh`), which seeds the
shipped office and writes `.build/office-join.yaml`. Then stand up a machine
per seat in play — Layer 3 does it in one line:

```bash
../cast-machines/provision-cast.sh 4105 4106     # the seats this scenario names
../cast-machines/provision-cast.sh               # or the whole office (91 VMs)
```

(Or join any machine by hand: `opendmo employee create`,
answering as the person you are playing — name and employee id land in
`me.md`. Run `opendmo employee doctor` and see every check green before you start.)

One machine per seat in play is enough; most scenarios need two, a few need
three or four. You and I split them: each of us drives a different machine,
and after every move the mover syncs, the watcher syncs, and both run
`opendmo board show` and confirm the same state on both screens (a move is
local until `opendmo office sync` carries it — scenarios 95 and 96 lean on
exactly that). Nothing here is scripted — every step is an ordinary `opendmo`
command, so whatever a person can do, you can watch me do, and the reverse.

### Human gates, and how a test run crosses them

Every `approve` on the shipped task workflow is `human: true`: an agent tool
cannot cross it, only a person at a keyboard. In a live walk that person is
you or me. In an automated run nobody is there — so the suite marks every
human stamp with an explicit gate line, always in this exact shape:

> **Gate (human):** Khalid Al-Qahtani `4105` — `opendmo task move <id> --to done`

The driver that plays the office reads the gate line, assumes the named seat
(that machine, that person), and injects the scripted move as if the human had
typed it — then carries on. The gate lines are the injection points: they are
what keeps a hundred human-in-the-loop workflows moving without a hundred
humans. Grep `Gate (human)` to list every stamp a run will need; a scenario
with no gate line never crosses a `human: true` edge. The asymmetry being
tested stays intact either way: the move still runs as a human command on the
gate-owner's machine, never as an agent tool call — scenario 7 is the proof
that the tool path stays shut.

### The cast (the recurring seats of Part I)

| Seat | Who | Department | Authority |
|---|---|---|---|
| `4101` | Abdullah Al-Rashid, CDO | cdo-office-data-strategy-performance | manager |
| `4102` | Mohammed Al-Shehri, Head of DMO | cdo-office-data-strategy-performance | lead |
| `4103` | Sara Al-Otaibi, Strategy & Performance | cdo-office-data-strategy-performance | member (senior) |
| `4104` | Reem Al-Anazi, PMO Coordinator | cdo-office-data-strategy-performance | member |
| `4105` | Khalid Al-Qahtani, Governance Manager | data-governance-ndmo-compliance | manager |
| `4106` | Noura Al-Zahrani, NDMO Compliance | data-governance-ndmo-compliance | member |
| `4107` | Faisal Al-Dossari, Policy & Standards | data-governance-ndmo-compliance | member |
| `4108` | Maha Al-Ghamdi, Catalog Manager | data-catalog-metadata-lineage | manager |
| `4109` | Yousef Al-Juhani, Catalog & Glossary | data-catalog-metadata-lineage | member |
| `4111` | Fahad Al-Mutairi, Quality Manager | data-quality-management | manager |
| `4120` | Majed Al-Harbi, Classification Manager | data-classification-protection | manager |
| `4123` | Jawaher Al-Dawsari, DPO | personal-data-protection-privacy | manager |
| `4124` | Munira Al-Shehri, PDPL Compliance | personal-data-protection-privacy | member |
| `4126` | Aisha Al-Zahrani, Sharing Manager | data-sharing-interoperability | manager |
| `4132` | Shatha Al-Anazi, BI Manager | bi-analytics-data-value | manager |
| `4135` | Rakan Al-Dossari, Platform Manager | data-engineering-data-platform | manager |
| `4136` | Ghada Al-Bishi, Data Engineer | data-engineering-data-platform | member |
| `4138` | Nada Al-Asmari, Data Owner | federated-data-governance-network | manager |
| `4139` | Mishal Al-Ruwaili, Data Steward | federated-data-governance-network | lead |
| `4140` | Arwa Al-Harbi, Data Custodian | federated-data-governance-network | member |

Every department manager reports to `4102`, whose home is the CDO office — so
every department's derived escalation points there, and the CDO office sits at
the top of the graph. That single fact drives scenarios 14, 15, and 18.

Parts II–VI draw on the full 91-seat roster — every seat in
`departments/*/employees.yaml`, juniors included. Each scenario names its
people inline with their backticked seat ids; the roster files are the
reference.

---

## 1. First morning in the office

A machine comes online and its owner wants to know who they are. On Ghada's
machine (`4136`), `opendmo employee agents` lists her one computed agent —
`2200-PLTF-4136`, `data-engineer` in `data-engineering-data-platform` — with
no configuration on her side: the row exists because
`departments/data-engineering-data-platform/agents.yaml` says so. She runs
`opendmo office show` and sees the whole org in one screen: 91 employees, 91
agents, 14 departments (the 13 CDO units plus `opendmo-administration`), and
the asset count, then each department with its
manager, member count, and assets. She logs a note
(`opendmo employee log standup --subject "picking up the nightly-load work" --tags task`)
and runs `opendmo office sync`. On Rakan's machine (`4135`), after his own
`opendmo office sync`, her note is in the activity. Awareness is the point: two
machines, zero wiring, one office.

## 2. Pairing an identity

Identity is computed from the office data, never claimed. Ghada runs
`opendmo employee switch` with no argument: it shows her employee id, her computed
agents, and — once she owns an active task — a suggestion for which agent fits
it. She pairs hers, `opendmo employee switch 2200-PLTF-4136`, and the pairing persists
to her personal layer (me.md), surviving restarts. Then she tries to grab her
manager's hat, `opendmo employee switch 2200-PLTF-4135`, and the office refuses,
listing exactly which agents are computed for her employee id and where they
come from (`departments/*/agents.yaml`). You can only be who the org data
says you are — there is no flag, no role claim, no config file to edit your
way into someone else's capability.

## 3. A second hat is one yaml row

Agents are pure work assignments, so giving Ghada a second hat touches
nothing but one agents file. On the hub's checked-out office, append to
`departments/data-quality-management/agents.yaml`:

```yaml
  - id: 1400-QLTY-4136
    employee_id: "4136"
    capability_id: data-quality-engineer
    capacity: 2
    status: available
```

Her `employees.yaml` row does not move — her home, authority, and
`reports_to` stay in data-engineering; the org chart is untouched. After a
sync, `opendmo employee agents` on her machine shows two rows, and `opendmo employee switch`
flips between them. Note what she gained and what she did not: in
data-quality she is now a department member (she can pick up its backlog,
scenario 5's door two) but holds no authority there — assign and approve stay
with Fahad and his lead. One person, two hats, one line of data.

## 4. The backlog is an ownerless task

There is no separate backlog structure — a backlog item is simply a task with
no owner. Sara (`4103`) files compliance work from her own desk, straight
into another department:

```bash
opendmo task add --title "Quarterly NDMO compliance self-assessment" \
  --department data-governance-ndmo-compliance --capability ndmo-compliance-specialist
```

The reply says it plainly: created at `queued`, owner
`backlog:data-governance-ndmo-compliance`. Anyone may file work anywhere —
creation is open; it is the *transitions* that are gated. After a sync, the
governance machines (Khalid `4105`, Noura `4106`) see the backlog headline
count it, while Sara's own board does not carry the card (it is not hers, and
governance does not escalate into her scope). `cat` the task file under
`system/tasks/` if you like: `owner_employee_id` is simply absent. That
absence *is* the backlog.

## 5. Two doors out of the backlog

The backlog has exactly two exits, both written in
`knowledge-base/workflows/task.yaml`: `assign` (`by: lead+`) and `pickup`
(`by: department`). Walk both, and the wall between them. Door one: Noura
(`4106`), a plain member with an agent row in governance, takes scenario 4's
task herself — `opendmo task move <id> --to assigned --employee 4106`. No
manager needed: pickup is open to any member of the owning department. Door
two: Sara files a second backlog task the same way; Faisal (`4107`, also a
member) tries to hand it to Noura — `--employee 4106` — and the office
refuses with the exact rule: a department edge self-assigns; giving work to
someone *else* needs lead+ in the owning department, and he holds `member`.
Khalid (`4105`, manager) then assigns it and it lands. Finally an outsider:
Ghada, with no agent row in governance, tries to pick up — refused, she is
not a member of the owning department. Both doors are data: edit one `by:`
line and the rule changes office-wide (scenario 12 does exactly that).

## 6. The approval is human, and senior

Noura drives her task as far as her authority reaches: start
(`opendmo task move <id> --to in-progress`), work, submit (`--to review`).
Then she tries to approve her own work to `done` and the office refuses,
teaching as it does: `review → done` is `approve`, `by: lead+`, and she is a
member of the owning department. Khalid approves it instead —
`opendmo task move <id> --to done` — and this transition is marked
`human: true` in the workflow, so his stamp is recorded as a human approval:
the activity entry carries `human_approver` alongside his employee id and
inferred agent. Run the same check from the other side: both machines show
the task `done`, and the audit trail names who moved what, when, and under
which authority. The refusal is as much the product as the approval — it
names the rule instead of just saying no.

## 7. The agent cannot stamp it

Same gate, other actor. Khalid pairs his agent and asks it to finish the job
for him on a task sitting in review:

```bash
opendmo employee ask 1200-GOVR-4105 "Task <id> is approved — move it to done with the tasks.update tool"
```

The agent has real Board tools (`tasks.create`, `tasks.update`) and its move
is refused at the kernel, not by prompt-engineering: the `task` workflow
gates `review → done` behind a human approver, and the error tells the agent
verbatim which command the human must run
(`opendmo task move <id> --to done`). The agent can carry work *to* the gate
— draft, start, submit — but a `human: true` edge is uncrossable from any
agent tool, on any machine, under any pairing. Khalid then runs the command
himself and it passes. One rule, two actors, opposite outcomes: that
asymmetry is the whole trust model.

## 8. The rework loop, run by a lead

Approval is `lead+`, not manager-only — the federated network shows it. Nada
(`4138`) files "Stewardship record for the vehicle-registry dataset" into her
own department's backlog (`--capability data-custodian`). Arwa (`4140`) picks
it up, starts, submits to review. Mishal (`4139`), the department's *lead*,
reviews and sends it back — `opendmo task move <id> --to in-progress` — the
`rework` edge, also `lead+`. Arwa reworks, resubmits. Mishal approves to
`done`. The manager never touched the task: everything above `member`
resolved at `lead`, because the ladder is `member < lead < manager` and every
senior edge in the shipped workflow says `lead+`. Read the audit at the end:
two submits, one rework, one human approval, all attributed. This is the
scenario to rerun after scenario 12 flips `rework` to `by: manager` — the
same Mishal move that passed here gets refused there.

## 9. Assigning with a context override

Work sometimes lands in the wrong place, and moving it is one atomic
transition, not a delete-and-recreate. Someone files "Fix the nightly load
failures" into data-quality (`--department data-quality-management
--capability data-quality-engineer`), but the failing job is platform work.
Fahad (`4111`), manager of the owning department, assigns it *out* in a
single move:

```bash
opendmo task move <id> --to assigned --employee 4136 \
  --department data-engineering-data-platform --capability data-engineer
```

The authority check runs where the task currently lives (Fahad is lead+ in
data-quality, so `assign` passes), and the new owner, department, and
capability ride the same write. After the move the task resolves cleanly in
its new home — Ghada holds a `data-engineer` agent there — and the activity
entry records the transition with the re-scope. One task id, one audit line,
zero duplicate cards.

## 10. A policy drafted from the knowledge base, signed by a human

Khalid needs the Data Governance Policy written, and his agent has the
office's knowledge to write it from. He pairs and asks:

```bash
opendmo employee ask 1200-GOVR-4105 "Draft our Data Governance Policy: use the template under system/templates/, ground it in the NDMO material in knowledge-base/ (frameworks, cross-map, your expertise notes), and write it to system/output/governance-policy/v1.md"
```

The agent's system prompt already carries its capability blueprint — the
`data-governance-manager` role and its expertise notes under "Your expertise"
— and its `knowledge-base.lookup` tool reaches the frameworks, domains, and
cross-map. It writes a complete draft citing the canonical framework ids.
Khalid reviews the file, signs it — `opendmo employee sign governance-policy` — and
syncs. On Noura's machine, after a sync, the signed policy is there to read,
with his name on the signature. The draft was agent work; the signature could
only ever be human. Same asymmetry as scenario 7, on the deliverable surface
instead of the Board.

## 11. Who owns X

"Who owns the Executive KPI Dashboard?" has exactly one answer in exactly one
place: `departments/bi-analytics-data-value/assets.yaml` says `owner: "4132"`
— Shatha. Walk the surface: `opendmo office show` shows each department's asset
count; the assets files name systems, dashboards, datasets, portals, pages,
and workflows, each with one owner. Now extend it: on the hub, add a dataset
to data-engineering's assets —

```yaml
  - id: hr-payroll-extract
    name: HR Payroll Extract
    type: dataset
    owner: "4136"
```

— sync, and `opendmo employee doctor` stays green. Then break it deliberately: change
the owner to `"9999"` and doctor's referential check names the exact file and
the dangling employee id. Fix it back. Two invariants did the work: asset ids
are unique office-wide, and every owner must exist in some department's
`employees.yaml`. Ownership questions never require a meeting.

## 12. The rule is a yaml line

The Board's law is data. Open `knowledge-base/workflows/task.yaml` on the hub
and change one word — the `rework` edge from `by: lead+` to `by: manager` —
then sync the machines. Rerun scenario 8's rework moment: Mishal (`4139`,
lead) tries to send Arwa's submitted work back and is now refused; Nada
(`4138`, manager) makes the same move and it passes. Revert the line, sync,
and Mishal's move works again. No release, no code change, no restart: the
kernel executes whatever states and transitions the office declares. The same
file explains scenarios 5–7 (who assigns, who picks up, which edge is
`human: true`), and eleven more workflow skeletons ship beside it —
`policy-draft`, `classification-review`, `data-sharing-request`,
`pipeline-build`, and the rest — ready to be given states and edges the same
way. Note where the run-side of a workflow lives: the departments that *run*
one carry it as an asset of `type: workflow` with a single owner (Rakan owns
`pipeline-build`), so even process has a name on it.

## 13. Urgency, deadlines, and computed overlays

Nothing decorative is ever stored on a task. Jawaher (`4123`) files an
urgent, already-late review into her own department:

```bash
opendmo task add --title "PIA for the visitor-tracking pilot" \
  --department personal-data-protection-privacy \
  --capability privacy-impact-rights-specialist \
  --priority urgent --due 2026-07-01
```

After a sync, every machine that can see it derives the same truth: the
backlog headline counts one urgent item, and the card wears `overdue` because
`due` is behind today and the state is not terminal — computed at render
time, by each machine independently. Move any task into `review` and it wears
`needs-approval` the same way: not because anyone tagged it, but because a
`human: true` edge leaves that state. Now `cat` the task file under
`system/tasks/`: no `overdue`, no `needs-approval`, no overlay field at all.
Change the machine's date or approve the task and the words vanish on their
own. Overlays are opinions the data has, not facts anyone wrote.

## 14. The manager's morning

Run this after a few of the other scenarios so the Board has traffic. Khalid
starts his day with `opendmo board pending`: one screen of what waits on *him* —
his own tasks where the ball is in his court, backlog items sitting at their
initial state, and the approvals only a lead-or-above can stamp. Then the
five filters, each a different question: `opendmo board show --filter mine` (my
cards), `--filter approvals` (the human gates I qualify for), `--filter
blocked` (own and downstream work wearing `blocked`), `--filter downstream`
(every department escalating into mine), `--filter upstream` (headline counts
of where my department escalates). He closes with `opendmo employee doctor`: with
governance flooded past its `wip_limit: 7`, the wip line comes back as an
advisory warning — a finding to read, exit code still zero — while a real
fault (a dangling reference, a task in a state its workflow does not have)
would fail loudly. The morning is three commands, and none of them needed a
status meeting.

## 15. Three altitudes of the same office

The same `opendmo board show`, three machines, three horizons — and nobody
configured any of it. On Abdullah Al-Rashid's machine (`4101`, CDO): manager
of the CDO office, into which every department's derived escalation flows, so
his downstream sweep is the whole office — every department's cards, grouped
by state. On Mohammed's machine (`4102`, Head of DMO): a *lead* in the same
department, so the same full sweep — lead+ standing is what opens downstream,
not the manager title. On Ghada's machine (`4136`, member): her own cards,
plus a single upstream headline line for the CDO office — counts only, no
cards; what happens above her is summarized, not exposed. All three views
fall out of one graph: each department escalates to the home department of
its manager's `reports_to`, and visibility walks that graph from wherever you
hold an agent. Change one `reports_to` line and the horizons redraw
themselves — scenario 18 shows what happens when you redraw them into a loop.

## 16. A handoff across departments

Majed (`4120`) is working "Reclassify the HR exports" and the classification
run turns up personal data — privacy's problem, not his. He hands it off:

```bash
opendmo task handoff <id> --employee 4124 \
  --department personal-data-protection-privacy --capability pdpl-compliance-specialist
```

A new task lands owned by Munira, at the initial state of its workflow, and
the two tasks are permanently linked — the old one carries a `handoff-to`
ref, the new one `handoff-from`, both on the audit trail, and doctor's
dangling-ref check watches those links forever after. Munira drives her side
— the card is born hers but at `queued`, so she walks it through the door
first (`--to assigned`), then starts and submits; Jawaher (`4123`), her
manager, approves it to done. Majed's
original task is untouched by any of this — his obligation ended where
privacy's began, and each department's Board shows only its own end of the
chain. Watch from both machines: two cards, one thread, no shared owner.

## 17. A broken task teaches, and a manager heals it

Task files are plain yaml on a hub anyone can edit, so the Board must refuse
to guess. On the hub, hand-edit one of governance's *assigned* tasks: set
`owner_employee_id: "4104"` — Reem, who holds no governance agent. After a
sync, the Board does not hide the card and does not crash: it shows it as
broken, with the reason spelled out — `4104` owns this task but has no
matching agent in the owning department, so the owner cannot act on it. Every
normal transition is refused with the same teaching text, which also names
the only exit: a manager in that department re-owns it. Khalid does exactly
that, riding a declared edge with a new owner —
`opendmo task move <id> --to in-progress --employee 4106` — and the task is
healthy again, owned by Noura, with the re-own on the audit trail. Bad data
gets quarantined, explained, and repaired through the front door; it never
silently disappears.

## 18. Breaking the org chart fails closed

The org graph is load-bearing, so a broken graph refuses to construct at all.
On one machine's local layer (deliberately *not* synced), give data-quality a
second manager: flip Layla's row (`4112`) to `authority: manager`. Now run
any command — `opendmo board show`, `opendmo employee agents`, anything: every one refuses,
naming the file and the rule — the department has two managers, and exactly
one employee per department holds `authority: manager`. Revert, all green.
Second break: point Abdullah Al-Rashid's `reports_to` (`4101`, the top — his
list is empty by design) at `"4136"`. The CDO office now escalates into
data-engineering, which escalates back up into the CDO office, and the load
fails with the cycle spelled out department by department. Revert again, run
`opendmo employee doctor`, green. Two lessons: the office would rather not exist than
exist wrong, and because the edits never synced, no other machine ever saw
the broken graph — fail-closed happens at the edge first.

## 19. Everyone syncs at once

Four people finish work in the same moment. Munira, Yousef, Aisha's
specialist Ibrahim, and Reem each log an entry on their own machine and run
`opendmo office sync` in the same window. The hub is a git remote, and git lets one
push win a given instant, so some machines get "the hub is busy, sync again"
on the first try. They sync again and converge — no lock server, no merge
prompts, no lost entries. When the dust settles, all four entries are visible
from every machine, in every activity view, exactly once. This is the race
that silently eats data in shared-spreadsheet offices; here it is visible,
named, and self-healing. Run it more than once — it is also the scenario that
tells you a hub is misbehaving before anything else will.

## 20. One task's life

The whole office in one thread. Sara (`4103`) files strategy-driven work into
the platform backlog: "Onboard the civil-registry source"
(`--department data-engineering-data-platform --capability data-engineer`).
Rakan assigns it to Ghada. Ghada runs `opendmo employee switch`, gets her data-engineer
hat suggested because this task is now hers, pairs it, starts the task, and
has her agent draft the onboarding plan from the knowledge base (`opendmo
employee ask 2200-PLTF-4136 ...` — the platform department even owns the
`source-onboarding` workflow as an asset). She submits to review. Her
self-approve attempt is refused — member. Rakan sends one rework, she
resubmits, and he approves it: the one `human: true` stamp in the chain. The
data now exists, so it must be findable: Ghada hands off to the catalog —
`opendmo task handoff <id> --employee 4109 --department
data-catalog-metadata-lineage --capability data-catalog-glossary-specialist`
— and Yousef walks the born-owned card through the door (`--to assigned`),
registers the source, and submits, with Maha approving his side. Then read
the whole story back: the activity trail shows every transition with its
human actor, their inferred agent, the department it resolved in, the one
human approver per gate, and the handoff links tying the two tasks into one
thread. Two boards, five people, one piece of work, no meeting.

---

**Part II. The value chain in motion (21-36)**

A source lands, engineering builds, quality gates, the catalog registers,
BI shows the value. These scenarios run work across the four delivery
departments and stress handoff threads, custom workflows, and re-scopes.

## 21. The value chain, four boards long

A new source arrives the way they really do: through the sharing desk. Ibrahim
`4127` closes an agreement for the partner wage file and files the build
straight into the platform backlog:

```bash
opendmo task add --title "Build the ingestion pipeline for the partner wage file" \
  --department data-engineering-data-platform --capability data-engineer
```

Ahmad `4184` assigns it to Ghadeer `4185`, who starts, builds, and submits.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <pipeline-id> --to done`

The data now exists, so it must be trusted: Ghadeer hands off,
`opendmo task handoff <pipeline-id> --employee 4112 --department data-quality-management --capability data-quality-analyst`.
Layla `4112` profiles the load, submits her findings.

> **Gate (human):** Bader Al-Aqeel `4152` — `opendmo task move <profile-id> --to done`

Trusted data must be findable: Layla hands off to the catalog
(`opendmo task handoff <profile-id> --employee 4110 --department
data-catalog-metadata-lineage --capability
data-lineage-documentation-specialist`). Huda `4110` documents
source-to-table lineage, submits.

> **Gate (human):** Waleed Al-Hamdan `4148` — `opendmo task move <lineage-id> --to done`

Findable data must earn its keep: Huda hands off to BI
(`opendmo task handoff <lineage-id> --employee 4133 --department
bi-analytics-data-value --capability dashboard-reporting-developer`). Ziyad
`4133` builds the wage dashboard and submits.

> **Gate (human):** Fares Al-Shubaili `4180` — `opendmo task move <dashboard-id> --to done`

Now read the thread back. Four tasks, each carrying its `handoff-from` and
`handoff-to` refs; each department's `opendmo board show` carried only its own
leg; the activity trail strings four human approvals, one per owning
department. One piece of value, four boards, and at no point did anyone hold
authority outside their own door.

## 22. The pipeline law gets its own states

The `pipeline-build` skeleton ships commented out beside `task.yaml`. Rakan
`4135` owns the Pipeline Build workflow asset, so he adopts it: on the hub's
checked-out office, uncomment the definition in
`knowledge-base/workflows/pipeline-build.yaml` so it reads:

```yaml
name: pipeline-build
states: [queued, assigned, building, testing, review, deployed]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: building, action: start, by: assignee }
  - { from: building, to: testing, action: test, by: assignee }
  - { from: testing, to: review, action: submit, by: assignee }
  - { from: review, to: building, action: rework, by: lead+ }
  - { from: review, to: deployed, action: approve, by: lead+, human: true }
review_states: [review]
```

He files "Rebuild the permits ingestion pipeline" into his own department's
backlog, then points the task at the new law: on the hub, set
`workflow: pipeline-build` in the task's file under `system/tasks/` (the same
hand-edit surface scenario 17 used), and sync. Abdulaziz `4186`, the junior
engineer, picks it up himself (`opendmo task move <id> --to assigned
--employee 4186`, pickup is open to any department member), then walks the new
vocabulary: start into `building`, test into `testing`. From there he tries
the shortcut, `--to deployed`, and the office refuses: the workflow declares
no transition from `testing` to `deployed`, and the error lists the one edge
that does leave `testing`. He submits to `review`; Ahmad `4184` sends one
rework back to `building`; Abdulaziz retests and resubmits.

> **Gate (human):** Rakan Al-Dossari `4135` — `opendmo task move <id> --to deployed`

The kernel executed states it had never heard of an hour earlier, and refused
the only move nobody had declared.

## 23. Source onboarding with two human gates

Some flows need a human twice. Adopt `source-onboarding` (Rakan `4135` owns
that workflow asset too): uncomment
`knowledge-base/workflows/source-onboarding.yaml` on the hub so it reads:

```yaml
name: source-onboarding
states: [queued, assigned, profiling, profile-review, loading, review, onboarded]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: profiling, action: start, by: assignee }
  - { from: profiling, to: profile-review, action: submit-profile, by: assignee }
  - { from: profile-review, to: loading, action: clear-profile, by: lead+, human: true }
  - { from: profile-review, to: profiling, action: rework, by: lead+ }
  - { from: loading, to: review, action: submit, by: assignee }
  - { from: review, to: onboarded, action: approve, by: lead+, human: true }
review_states: [profile-review, review]
```

File "Onboard the national address registry" into the platform backlog, point
it at the workflow the same way scenario 22 did, and sync. Ahmad `4184`
assigns Ghada `4136`. She pairs `2200-PLTF-4136` and has it draft the
profiling plan from the knowledge base
(`opendmo employee ask 2200-PLTF-4136 "Draft the profiling checklist for the address registry from knowledge-base/ and the source-onboarding notes"`),
then drives the card to `profile-review`. Both review states wear
`needs-approval` on every board, because a `human: true` edge leaves each of
them.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <id> --to loading`

Ghada runs the load and submits to `review`.

> **Gate (human):** Rakan Al-Dossari `4135` — `opendmo task move <id> --to onboarded`

One task, two stamps, two different humans: the agent carried the work to
each gate, and a person crossed it both times.

## 24. Mentorship has no authority column

Shatha `4132` adopts `dashboard-build`: uncomment
`knowledge-base/workflows/dashboard-build.yaml` on the hub so it reads:

```yaml
name: dashboard-build
states: [queued, assigned, wireframe, build, review, live]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: wireframe, action: start, by: assignee }
  - { from: wireframe, to: build, action: accept-wireframe, by: lead+ }
  - { from: build, to: review, action: submit, by: assignee }
  - { from: review, to: build, action: rework, by: lead+ }
  - { from: review, to: live, action: approve, by: lead+, human: true }
review_states: [review]
```

She files "Municipal permits dashboard" into the BI backlog and points it at
the workflow. Hattan `4182`, the junior dashboard developer, picks it up.
Salwa `4181`, the senior developer, mentors him through it: she reviews his
wireframe layer by layer and logs the session
(`opendmo employee log mentoring --subject "wireframe walkthrough with 4182" --tags task`).
The wireframe itself is accepted by Fares `4180`: `accept-wireframe` is a
`lead+` edge, so the lead moves the card into `build`. Hattan builds and
submits. Salwa spots a broken filter and tries to send it back herself,
`opendmo task move <id> --to build`, and the office refuses: `rework` is
`by: lead+`, and Senior is a band on her title, not a value in her authority
column, which says `member`. Fares runs the rework with her notes attached to
his log entry; Hattan fixes and resubmits.

> **Gate (human):** Fares Al-Shubaili `4180` — `opendmo task move <id> --to live`

The junior did the work, the senior did the teaching, and the ladder never
bent for either.

## 25. A metric is defined by everyone, published by the manager

Adopt `metric-definition` (Shatha `4132` owns it): uncomment
`knowledge-base/workflows/metric-definition.yaml` so it reads:

```yaml
name: metric-definition
states: [queued, assigned, drafting, review, published]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: drafting, action: start, by: assignee }
  - { from: drafting, to: review, action: submit, by: assignee }
  - { from: review, to: drafting, action: rework, by: lead+ }
  - { from: review, to: published, action: publish, by: manager, human: true }
review_states: [review]
```

Note the last edge: `by: manager`, deliberately narrower than `lead+`. A
metric definition binds the whole department, so only its one manager can
publish it. File "Define: cost per served dataset" into the BI backlog, point
it at the workflow, and let Fares `4180` assign Abeer `4134`. She drafts with
her agent (`opendmo employee ask 2100-ANYL-4134 "Draft the cost-per-served-dataset definition from the knowledge base metric notes"`)
and submits. Fares tries to publish and the office refuses: the edge says
`by: manager`, and lead standing does not satisfy an edge that asks for the
manager by name.

> **Gate (human):** Shatha Al-Anazi `4132` — `opendmo task move <metric-id> --to published`

A published metric needs its business term in the glossary, so Abeer hands
off: `opendmo task handoff <metric-id> --employee 4109 --department
data-catalog-metadata-lineage --capability data-catalog-glossary-specialist`.
Yousef's `4109` leg runs the plain default task law, no edit needed: he
starts, writes the glossary entry, submits.

> **Gate (human):** Maha Al-Ghamdi `4108` — `opendmo task move <glossary-id> --to done`

One thread, two workflows: the custom law where the department chose one, the
shipped law everywhere else.

## 26. The re-scope moves your authority with the task

Hamad `4131` on the open-data side files "Regional permits dashboard refresh"
into the BI backlog (`--capability dashboard-reporting-developer`). Ziyad
`4133` reads the card and sees the source table does not exist yet: this is
pipeline work wearing a dashboard title. He tries to send it where it
belongs:

```bash
opendmo task move <id> --to assigned --employee 4185 \
  --department data-engineering-data-platform --capability data-engineer
```

Refused: `assign` is `by: lead+` resolved in the owning department, which is
still BI, and Ziyad is a member there. Fares `4180` runs the identical
command and it passes: the authority check ran where the card lived, and the
new owner, department, and capability rode the same write. Ghadeer `4185`
builds the missing table and submits. Now the second lesson: Fares, still
feeling responsible for the card he re-homed, tries to rework it, and is
refused: the task's owning department is now data-engineering-data-platform,
`by:` resolves there, and his BI lead standing did not travel with the card.
Re-scoping a task re-scopes your authority over it, in the same write.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <id> --to done`

## 27. The quality gate says no, through the front door

Run this after scenario 21, or stage a finished wage-file load first.
Bader `4152` assigns "Profile the wage-file load" to Shahad `4154`, the
junior analyst, and pairs her with Rana `4153`, the senior engineer, for the
run. Shahad has her agent draft the checks
(`opendmo employee ask 1400-QLTY-4154 "Draft completeness and validity checks for the wage-file load from the knowledge base"`),
runs them with Rana beside her, and finds null keys in the identifier column:
the load fails the completeness floor. She submits the findings.

> **Gate (human):** Fahad Al-Mutairi `4111` — `opendmo task move <profiling-id> --to done`

The defect lives upstream, and here is the wall: Bader tries to reopen
engineering's finished pipeline card,
`opendmo task move <pipeline-id> --to in-progress`, and the office refuses:
`rework` runs `review → in-progress` and resolves in
data-engineering-data-platform, where his quality lead standing counts for
nothing, and the card sits at `done`, a state no declared transition leaves.
Cross-department rework is not a reach into another board: it is a new task.
Rana files it through the front door:

```bash
opendmo task add --title "Fix wage-file null keys: rejected by quality profiling <profiling-id>" \
  --department data-engineering-data-platform --capability dataops-engineer --priority high
```

Malak `4187`, the junior dataops engineer, picks it up from the backlog,
patches the extraction, and submits.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <fix-id> --to done`

Two boards, one defect, zero cross-department writes.

## 28. The dataset gets a name, an owner, and a glossary page

A pipeline's output is an asset the moment it exists, so give it its one
line. On the hub, append to
`departments/data-engineering-data-platform/assets.yaml`:

```yaml
  - id: wage-file-dataset
    name: Partner Wage File Dataset
    type: dataset
    owner: "4185"
```

Ghadeer `4185` owns what she built, sitting beside Rakan's `4135` platform
and workflow assets in the same file. Sync, and `opendmo employee doctor`
stays green: the owner resolves, the id is fresh. Now the catalog does its
half: Maha `4108` assigns "Register wage-file-dataset: catalog entry and
glossary terms" to Jood `4150`, the junior glossary analyst. Njoud `4149`,
the senior catalog specialist, walks her through the Metadata Registry
conventions first and logs the session
(`opendmo employee log mentoring --subject "registry conventions with 4150" --tags task`).
Jood drafts the entry with her agent
(`opendmo employee ask 1300-CTLG-4150 "Draft the catalog record and glossary terms for wage-file-dataset from the knowledge base"`),
starts, writes, submits.

> **Gate (human):** Waleed Al-Hamdan `4148` — `opendmo task move <id> --to done`

"Who owns X" now answers along the whole chain from one surface: the
pipeline workflow is Rakan's, the dataset is Ghadeer's, the registry that
describes it is Maha's. Three artifacts, three owners, three yaml rows.

## 29. Two juniors, one card

Njoud `4149` files two cards into the catalog backlog: "July catalog sweep:
stale entries" (`--capability data-catalog-glossary-specialist`) and
"Backfill lineage for the permits pipeline"
(`--capability data-lineage-documentation-specialist`). Jood `4150` and
Yazeed `4151` both go for the sweep. In the same window, each runs the pickup
from their own machine:

```bash
opendmo task move <sweep-id> --to assigned --employee 4150   # Jood's machine
opendmo task move <sweep-id> --to assigned --employee 4151   # Yazeed's machine
```

The hub is a git remote, so one push lands first. Jood's does; Yazeed's sync
comes back "the hub is busy, sync again". After his re-sync the board shows
the sweep owned by Jood, and his retried pickup is refused with the state
spelled out: `pickup` rides `queued → assigned`, and the card is no longer at
`queued`. No lock server decided this, and no card ended up with two owners:
the same convergence that settles scenario 19's log race settles a
transition race, and the audit carries exactly one pickup. Yazeed takes the
lineage card instead, the one that matches his capability anyway, and both
juniors are working inside a minute.

## 30. The value report goes upstairs

Sara `4103` files "Q2 data value report" into the BI backlog
(`--capability data-product-value-specialist --due 2026-07-24`). Fares `4180`
assigns it to Aljohara `4183`, the junior data value analyst. She starts,
has her agent pull the narrative together
(`opendmo employee ask 2100-ANYL-4183 "Draft the Q2 value narrative: adoption, served datasets, and the wage dashboard, from the knowledge base"`),
and submits.

> **Gate (human):** Shatha Al-Anazi `4132` — `opendmo task move <report-id> --to done`

The report's customer sits upstairs, so Aljohara hands it off:
`opendmo task handoff <report-id> --employee 4141 --department
cdo-office-data-strategy-performance --capability
data-strategy-performance-manager`. Lina `4141` folds it into the quarterly
performance brief. Rayan `4142`, the junior strategy analyst, eager to help,
tries to push her card forward, `opendmo task move <brief-id> --to review`,
and the office refuses: `submit` is `by: assignee`, and the card is Lina's.
Helping is welcome; acting as someone else is not a thing the Board can
express. Lina finishes and submits it herself.

> **Gate (human):** Mohammed Al-Shehri `4102` — `opendmo task move <brief-id> --to done`

The CDO office consumed the chain's product without ever owning a leg below
it: the value flowed up the same handoff links the work flowed down.

## 31. The 2am pipeline incident

Talal `4137` gets paged: the nightly wage load is failing. He files and takes
the work in two commands, no manager awake:

```bash
opendmo task add --title "Nightly wage load failing: broken watermark" \
  --department data-engineering-data-platform --capability dataops-engineer \
  --priority urgent --due 2026-07-13
opendmo task move <incident-id> --to assigned --employee 4137
```

He starts, patches the watermark logic, submits at 3:40.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <incident-id> --to done`

A patch shipped at night needs an independent check, so Talal hands off
validation: `opendmo task handoff <incident-id> --employee 4113 --department
data-quality-management --capability data-quality-engineer`. Turki's `4113`
card sits at its starting line while he commutes, and Bader `4152`, impatient
to close the incident, tries to start it for him:
`opendmo task move <validation-id> --to in-progress`. Refused: `start` is
`by: assignee`. The ladder gives a lead assign, rework, and approve, but no
rung of it lets anyone drive another person's card: assignee-scoped edges
bind leads and managers exactly as hard as members. Turki arrives, starts,
replays the load against the completeness checks, and submits.

> **Gate (human):** Bader Al-Aqeel `4152` — `opendmo task move <validation-id> --to done`

## 32. The law changes under a live task

Run this while a `pipeline-build` card is in flight: Abdulaziz `4186` has one
sitting at `testing`. Quality wants a seat inside the pipeline law itself,
and both halves of that are data. First, an engineering hat for Muath
`4155`: append to `departments/data-engineering-data-platform/agents.yaml`:

```yaml
  - id: 2200-PLTF-4155
    employee_id: "4155"
    capability_id: data-quality-engineer
    capacity: 2
    status: available
```

Second, Rakan `4135`, owner of the Pipeline Build workflow asset, edits
`knowledge-base/workflows/pipeline-build.yaml`: add `quality-check` to the
states line and replace the single `testing → review` edge with:

```yaml
  - { from: testing, to: quality-check, action: request-check, by: assignee }
  - { from: quality-check, to: review, action: verify, by: department }
```

Sync everywhere. Abdulaziz runs his usual submit, `--to review`, and is
refused: no `testing → review` transition exists anymore. The kernel executes
today's law, not the law his task started under: workflow edits apply to
in-flight cards the moment they sync. So he rides the new edge,
`--to quality-check`, and Muath `4155`, a department member now through one
yaml row, runs the verification and moves it on: `opendmo task move <id> --to
review` passes because `verify` is `by: department` and his new agent row
makes him one.

> **Gate (human):** Rakan Al-Dossari `4135` — `opendmo task move <id> --to deployed`

One quality engineer embedded in another department's law, without his home,
authority, or `reports_to` moving an inch.

## 33. Downstream visibility is not downstream authority

Stage a review card in engineering, or run this while scenario 21's pipeline
leg waits: Ghadeer's `4185` card has sat at `review` for two days and Sara
`4103` wants to know where her wage dashboard is. Mohammed `4102` runs
`opendmo board show --filter downstream` from the CDO office: every
department's derived escalation flows into his, so the sweep walks the whole
office and finds the card, grouped under `review`, wearing `needs-approval`.
He tries to unblock it himself, `opendmo task move <id> --to done`, and the
office refuses: `approve` resolves in data-engineering-data-platform, and
lead standing in the CDO office does not exist there. The escalation graph
grants sight, never hands. He does what the graph is actually for: logs the
nudge (`opendmo employee log followup --subject "wage pipeline waiting on
review since Tuesday" --tags task`) and syncs. Ahmad `4184` reads it in the
activity, checks the diff, and stamps the gate that was always his.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <id> --to done`

Two rules in one refusal: visibility walks the escalation graph downstream,
and authority never leaves the owning department.

## 34. Assign warns about a hat that does not exist, and the door catches it

Fahad `4111` files "Monthly completeness scorecard for the wage dataset"
into his own backlog with `--capability data-quality-analyst`. Bader `4152`
wants Turki `4113` on it and assigns:
`opendmo task move <id> --to assigned --employee 4113`. It passes — with a
warning attached: `4113` holds no `data-quality-analyst` agent row in
data-quality-management, and the office says so in the reply. Creation and
assignment ahead of the matching hat are deliberately legal (hire the hat
later); it is the *acting* that is gated. Turki proves it by trying to start:
refused, the same broken-ownership teaching scenario 17 showed — he owns a
card he holds no matching agent for, and every normal transition is blocked
until a manager in the owning department re-owns it. The scorecard is really
check engineering, so Fahad, the manager, heals it on the declared edge with
a re-scope, keeping Turki as the owner:

```bash
opendmo task move <id> --to in-progress --employee 4113 --capability data-quality-engineer
```

It lands: the capability override rides the move, the department stays home,
and the card now resolves against Turki's real agent row, `1400-QLTY-4113`.
Note the division of labor the walk just exposed: the assign *warns*, the
act *refuses*, and only a manager repairs. Turki codes the checks and
submits.

> **Gate (human):** Bader Al-Aqeel `4152` — `opendmo task move <id> --to done`

## 35. One gate, two stampers

Ghadeer `4185` files "Harden the wage-pipeline alerting" into her own
department's backlog (`--department data-engineering-data-platform
--capability data-engineer`), picks it up, starts, and submits it to `review`
at the exact moment two lead+ hats are watching: Ahmad `4184` at the office,
Rakan `4135` at home. Both decide to approve, each on their own machine, in the
same window:

```bash
opendmo task move <id> --to done    # run by 4184 and by 4135, concurrently
```

The hub is a git remote, so one push lands first. Ahmad's does.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <id> --to done`

When the window is wide enough that Rakan syncs first, Ahmad's push comes
back "the hub is busy, sync again"; after the re-sync his board already shows
`done` and a re-run is refused — no `review` left to approve. When the
window is truly simultaneous, both local stamps are legal against each
machine's view and the merge converges cleanly: the card reaches `done`
exactly once, and the trail retains BOTH attestations — two humans who each
genuinely reviewed and approved. The state machine cannot double-fire; the
audit does not pretend only one person acted. (Whether the task itself should
name a single canonical approver is an open design question — flagged as B4.)

## 36. Every output has exactly one name

Close the chain by naming its outputs. On the hub, append the dashboard from
scenario 21 to `departments/bi-analytics-data-value/assets.yaml`:

```yaml
  - id: wage-insights-dashboard
    name: Wage Insights Dashboard
    type: dashboard
    owner: "4133"
```

Ziyad `4133` built it; Ziyad owns it. Then make the mistake that offices
make: while adding engineering's serving views to
`departments/data-engineering-data-platform/assets.yaml`, reuse an id that
already exists office-wide:

```yaml
  - id: executive-dashboard
    name: Wage Serving Views
    type: dataset
    owner: "4137"
```

Sync a machine and run `opendmo employee doctor`: the referential check fails
loudly, naming the colliding id `executive-dashboard` and both files that
claim it: BI's, where Shatha `4132` has owned the Executive KPI Dashboard
since day one, and engineering's new row. Asset ids are office-wide unique,
not per-department: two departments cannot each have their own
`executive-dashboard`. Fix the row to a fresh id, `wage-serving-views`, with
Talal `4137` as owner since he runs the serving layer, sync, and doctor is
green. Finish with `opendmo office show`: both departments' asset counts tick
up by one, and the whole wage chain, pipeline to dataset to dashboard, now
reads from yaml with one owner per artifact and not a single meeting behind
any of them.

---

**Part III. Governance, privacy, and protection (37-52)**

Compliance sweeps, policy drafts, PDPL and privacy-impact work,
classification runs, and the federated stewardship network, with the
escalation graph and the audit trail doing the bookkeeping.

## 37. The assessment sweep

The quarterly NDMO self-assessment arrives as five backlog cards, and the two
doors out of the backlog get walked at volume. Khalid (`4105`) files five
tasks into his own department: three assessment tasks
(`--department data-governance-ndmo-compliance --capability ndmo-compliance-specialist`)
and two policy-evidence tasks (`--capability data-policy-standards-specialist`).
The board headline counts five. Noura (`4106`) picks one up
(`opendmo task move <id-1> --to assigned --employee 4106`), and Rahaf (`4147`),
the junior analyst, picks up another the same way: pickup is open to any
member of the owning department, and junior is a member like any other. Then
Haifa (`4145`), the *Senior* NDMO Compliance Specialist, tries to hand the
third assessment to Rahaf with `--employee 4147` and is refused, with the
rule named: giving work to someone else is `assign`, `by: lead+`, and Senior
is a word in her title, not a rung on the ladder. Her authority row says
`member`. Tariq (`4144`), the lead, assigns the third to Haifa herself and
the two policy tasks to Anas (`4146`) and Faisal (`4107`), whose agents carry
the matching capability. Five cards, zero left at `queued`, one refusal that
drew the line between a title and an authority.

## 38. Policy-draft goes live, and the sign-off climbs one rung higher

Governance owns the `policy-draft` workflow as an asset (owner `4105`), but
the skeleton ships commented out. On the hub, open
`knowledge-base/workflows/policy-draft.yaml`, uncomment it, and give it these
lines:

```yaml
name: policy-draft
states: [queued, drafting, review, signed]
initial: queued
transitions:
  - { from: queued, to: drafting, action: assign, by: lead+ }
  - { from: queued, to: drafting, action: pickup, by: department }
  - { from: drafting, to: review, action: submit, by: assignee }
  - { from: review, to: drafting, action: rework, by: lead+ }
  - { from: review, to: signed, action: approve, by: manager, human: true }
review_states: [review]
```

Khalid files "Draft the Data Classification Policy" into governance's
backlog, then, on the hub, points the task at the new workflow: the task's
file under `system/tasks/` carries `workflow: task` by default; change that
line to `workflow: policy-draft` and sync. Faisal (`4107`) picks it up (now
landing at `drafting`), pairs `1200-GOVR-4107`, and has the agent write the
draft from the office's own knowledge:

```bash
opendmo employee ask 1200-GOVR-4107 "Draft the Data Classification Policy: use the template under system/templates/, ground it in the NDMO material in knowledge-base/, and write it to system/output/data-classification-policy/v1.md"
```

He submits to `review`. Tariq (`4144`), the lead, tries to approve and is
refused: this workflow's approve edge says `by: manager`, deliberately
stricter than the default task workflow's `lead+`. A policy binds the whole
entity, so only the department's one manager can sign it. Khalid stamps it.

> **Gate (human):** Khalid Al-Qahtani `4105` — `opendmo task move <id> --to signed`

He then signs the deliverable itself, `opendmo employee sign
data-classification-policy`, and after a sync the signed policy reads back
from any machine. The draft was agent work. The signature never was.

## 39. Thirty days on the clock, and only the assignee may start

A data subject access request lands with a statutory deadline. Jawaher
(`4123`) files it with the clock attached:

```bash
opendmo task add --title "DSR-2214: compile the requester's records" \
  --department personal-data-protection-privacy \
  --capability privacy-impact-rights-specialist \
  --priority urgent --due 2026-08-10      # pick a date ~30 days after the day you walk this
```

Jumana (`4168`), the Privacy Lead, assigns it to Salman (`4125`), the
department's rights specialist. Salman is in a meeting, so Wijdan (`4170`),
the junior privacy impact analyst, tries to get it moving for him:
`opendmo task move <id> --to in-progress`. Refused, and the rule is exact:
`start` is `by: assignee`, and the task's owner is `4125`. Wijdan is a
member of the department and even holds the same capability, and none of
that matters: assigned work belongs to its owner, not to whoever is nearest.
Salman starts it himself, compiles the records, submits to `review`, and
Jumana approves well inside the deadline, so the card never wears `overdue`.

> **Gate (human):** Jumana Al-Saleh `4168` — `opendmo task move <id> --to done`

## 40. Classification-review runs, and nobody skips a state

Majed (`4120`) owns the `classification-review` workflow asset, so he adopts
it: on the hub, uncomment `knowledge-base/workflows/classification-review.yaml`
and give it these lines:

```yaml
name: classification-review
states: [queued, assigned, assessing, decision, done]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: assessing, action: start, by: assignee }
  - { from: assessing, to: decision, action: submit, by: assignee }
  - { from: decision, to: assessing, action: rework, by: lead+ }
  - { from: decision, to: done, action: approve, by: lead+, human: true }
review_states: [decision]
```

He files "Classification review: civil-registry extracts"
(`--capability data-access-governance-specialist`) and binds the task to the
workflow the same way scenario 38 did. Lubna (`4164`) assigns it to Hessa
(`4121`). Hessa already knows the answer and tries to jump straight to the
verdict: `opendmo task move <id> --to decision`. Refused: the workflow
declares no edge from `assigned` to `decision`, and the kernel executes only
declared transitions. An assessment you never opened cannot produce a
decision. She starts (`--to assessing`), runs the assessment, submits
(`--to decision`), and Majed stamps the classification.

> **Gate (human):** Majed Al-Harbi `4120` — `opendmo task move <id> --to done`

## 41. The sharing request that went through classification and came back

A sharing request cannot move until the data has a classification, and the
Board can say so as a thread of linked tasks. Afnan (`4172`) files
"SR-88: ministry-of-transport vehicle-registry extract" into her own backlog
(`--department data-sharing-interoperability --capability
data-sharing-agreement-specialist`) and assigns it to Marwan (`4173`), who
starts it and hits the gap: no classification on record. He hands the
question sideways:

```bash
opendmo task handoff <id-1> --employee 4165 \
  --department data-classification-protection --capability data-access-governance-specialist
```

Hussam (`4165`) now owns a linked task carrying `handoff-from`. He starts,
runs the assessment, writes the ruling to the task, submits his side, and
Lubna (`4164`) approves it.

> **Gate (human):** Lubna Al-Sudairi `4164` — `opendmo task move <id-2> --to done`

Marwan's own card never moved through any of that: the handoff linked a new
task, it did not park his. After a sync he reads the finished ruling through
the `handoff-to` ref on his card, folds the classification decision into the
agreement, submits, and Afnan closes her department's end.

> **Gate (human):** Afnan Al-Rajhi `4172` — `opendmo task move <id-1> --to done`

Read the trail: two tasks, one `handoff-to`/`handoff-from` pair, each
department approving only its own leg, and doctor's dangling-ref check
watching the link from now on. No task ever crossed a wall; the work did.

## 42. Masking and retention: two lead+ hands on two different edges

Sattam (`4169`), the senior PDPL specialist, files "Masking and retention
decision for the employee-records extract" into classification's backlog
(`--department data-classification-protection --capability
data-masking-retention-specialist`). Sultan (`4122`) picks it up, pairs
`1700-CLSF-4122`, and has the agent draft the masking matrix and retention
schedule from the knowledge base, then submits to `review`. Atheer (`4166`),
the junior masking analyst, spots a column the draft forgot and tries to
send it back herself: `opendmo task move <id> --to in-progress`. Refused,
rule named: `rework` is `by: lead+` and she is a member. What she can do is
put her finding on the record, `opendmo employee log review-note --subject
"masking matrix misses the national-id column" --tags task`, and after a
sync Lubna (`4164`) reworks the task citing exactly that note. Sultan fixes
the matrix and resubmits, and Majed (`4120`) approves. Note who touched
which edge: the lead ran `rework`, the manager ran `approve`, and both were
legal because `lead+` names a floor, not a person.

> **Gate (human):** Majed Al-Harbi `4120` — `opendmo task move <id> --to done`

## 43. The stewardship network in motion

Nada (`4138`) owns the `stewardship-record` workflow asset, and this is the
week it earns its keep. On the hub, uncomment
`knowledge-base/workflows/stewardship-record.yaml` and give it these lines:

```yaml
name: stewardship-record
states: [queued, assigned, recording, verify, published]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: recording, action: start, by: assignee }
  - { from: recording, to: verify, action: submit, by: assignee }
  - { from: verify, to: recording, action: rework, by: lead+ }
  - { from: verify, to: published, action: approve, by: lead+, human: true }
review_states: [verify]
```

Nada files four record tasks into her own backlog and binds each to the
workflow as in scenario 38: business-glossary stewardship for the
civil-registry domain (`--capability data-steward`), a technical lineage
record (`data-steward`), a custody record for the source systems
(`data-custodian`), and a reference-data stewardship record (`data-steward`).
Sameer (`4188`), Ruba (`4189`), and Hamzah (`4191`) pick up the steward
records; Dhai (`4190`) picks up the custody record. Four machines start,
record, and submit to `verify` in parallel, and Mishal (`4139`), the
network's steward and lead, walks the verify column stamping each one to
`published`.

> **Gate (human):** Mishal Al-Ruwaili `4139` — `opendmo task move <id-1> --to published`

> **Gate (human):** Mishal Al-Ruwaili `4139` — `opendmo task move <id-2> --to published`

> **Gate (human):** Mishal Al-Ruwaili `4139` — `opendmo task move <id-3> --to published`

> **Gate (human):** Mishal Al-Ruwaili `4139` — `opendmo task move <id-4> --to published`

The manager never appears: `lead+` resolved at lead, four times, and the
federated network ran a whole publication cycle inside one department.

## 44. Escalation climbs the derived graph, and authority stops at the wall

Scenario 37's sweep surfaces a gap too wide for one department: the entity
has no records-retention mandate at all. Escalation is derived, never
stored: governance's manager (`4105`) reports to `4102`, whose home is the
CDO office, so that is where the decision lives. Khalid files it there:

```bash
opendmo task add --title "Decision needed: entity-wide records-retention mandate" \
  --department cdo-office-data-strategy-performance --capability dmo-director --priority high
```

From his own machine, `opendmo board show --filter upstream` shows the CDO
office as a headline count: he can see that the graph points there, not what
is on its cards. On Mohammed's machine (`4102`), `--filter downstream` shows
governance's traffic and his own department's new backlog item. Mohammed
picks it up (he holds the `dmo-director` agent), starts, drafts the mandate
memo, and submits. Khalid, impatient, tries to approve the thing he filed:
`opendmo task move <id> --to done`. Refused, and the rule is the one that
holds the whole office together: `by:` resolves in the task's owning
department, Khalid holds no agent in the CDO office, and being a manager
somewhere is being nobody everywhere else. Abdullah Al-Rashid (`4101`)
stamps the mandate.

> **Gate (human):** Abdullah Al-Rashid `4101` — `opendmo task move <id> --to done`

## 45. The audit reads the office, not the hub

NDMO auditors ask for evidence, and the evidence is already written. Haifa
(`4145`) walks them through the trail from her own machine: every transition
of scenario 37's and 38's tasks sits in the activity with its actor, the
inferred agent, the department it resolved in, and `human_approver` on each
gate. `cat` a task file under `system/tasks/` and there is nothing
decorative to dispute: no overlay fields, only owner, state, and refs. Rahaf
(`4147`) files the index, `opendmo employee log audit-evidence --subject
"NDMO audit evidence index Q3" --tags audit`, and syncs so the index itself
becomes part of the record. Then Jawaher (`4123`) wants the hub's own view
of the board and tries `opendmo hub board` from her machine. It fails at the
first wall: there is no hub checkout on an employee machine at all (`no hub
at ~/opendmo-hub`) — hub surfaces run where the hub lives, and scenario 100
walks the deeper gate that guards them there. The dead end costs the audit
nothing: everything the hub knows about the office is already synced to
every machine, which is the point. The audit trail is not a report someone
writes afterward. It is the office, read back.

## 46. An erasure request crosses the office

Some work should never idle in a backlog. Jumana (`4168`) creates the task
already owned:

```bash
opendmo task add --title "DSR-2231: erasure request, verification and execution plan" \
  --employee 4171 --department personal-data-protection-privacy \
  --capability pdpl-compliance-specialist --priority high --due 2026-08-05
```

A `--employee` on add names the owner at birth, but the card still enters at
the workflow's initial state: it sits at `queued`, owned, and `start` only
leaves `assigned`. Thamer (`4171`) walks it through the door himself —
`opendmo task move <id-1> --to assigned`, the department edge, self-standing
since the card is already his — then starts it, verifies identity and legal
basis, and finds the
records live on the Data Platform, another department's asset. Creation is
open, so he files the purge straight into engineering's backlog
(`--department data-engineering-data-platform --capability data-engineer`).
Ahmad (`4184`), the engineering lead, assigns it to Ghadeer (`4185`), who
purges the records, submits, and gets the human stamp on engineering's side.

> **Gate (human):** Ahmad Al-Ballaa `4184` — `opendmo task move <id-2> --to done`

Thamer confirms the deletion against the platform, notes the engineering
task id in his log entry, submits his own task, and the DPO closes the
request.

> **Gate (human):** Jawaher Al-Dawsari `4123` — `opendmo task move <id-1> --to done`

One statutory request, two departments, two approvals, each stamped by the
department that owns the consequence.

## 47. Done is a wall

Last week Naif (`4167`) picked "Quarterly access recertification:
data-platform service accounts" out of classification's backlog
(`--capability data-access-governance-specialist`), drove it through, and
Lubna stamped it.

> **Gate (human):** Lubna Al-Sudairi `4164` — `opendmo task move <id-1> --to done`

This week a service account surfaces that the recertification missed. Naif
tries the obvious thing, reopening the card:
`opendmo task move <id-1> --to in-progress`. Refused, rule named: the task
workflow declares no transition out of `done`. Terminal means terminal, and
that is a feature of the audit record, not a gap in it: the approved card,
its human stamp, and its trail stay exactly as the auditors will find them.
The fix is new work that names the old: Naif files "Follow-up to <id-1>:
recertify the missed service account" into the backlog, picks it up himself,
and drives it to review, where Lubna (`4164`) stamps the second card.

> **Gate (human):** Lubna Al-Sudairi `4164` — `opendmo task move <id-2> --to done`

Two cards, two stamps, and a history that never got rewritten.

## 48. A state the workflow does not have

Task files are plain yaml, and someone tidying the hub by hand can write a
word the law never declared. Nada (`4138`) files "Custody record for the
water-utility metering dataset" (`--capability data-custodian`), Arwa
(`4140`) picks it up and starts it. Then, on the hub, hand-edit the task's
file under `system/tasks/` and set `state: archived`. After a sync, Arwa's
card is quarantined, not hidden: the Board shows it broken with the reason
spelled out, `archived` is not a state of the `task` workflow, and every
transition she attempts is refused with the same teaching text. Her
`opendmo employee doctor` goes red, naming the exact file and the undeclared
state, a real fault with a nonzero exit, unlike the advisory wip warning
that stays green. The repair is the same door the damage came through: on
the hub, set the line back to `state: in-progress`, sync, doctor green. Arwa
finishes the record and submits, and Nada stamps it.

> **Gate (human):** Nada Al-Asmari `4138` — `opendmo task move <id> --to done`

Bad data was quarantined, explained, and fixed. It never once looked normal.

## 49. Privacy gets a register

The privacy department ships with `assets: []`, and a DPO without a RoPA is
a DPO with a problem. On the hub, give
`departments/personal-data-protection-privacy/assets.yaml` its first assets:

```yaml
assets:
  - id: ropa-register
    name: Records of Processing Activities Register
    type: dataset
    owner: "4123"
  - id: pia-register
    name: Privacy Impact Assessment Register
    type: dataset
    owner: "4123"
```

Sync, and `opendmo office show` ticks the office's asset count up by two;
"who owns the RoPA" now has exactly one answer in exactly one file: Jawaher
(`4123`). The register is only worth owning if it moves, so Jumana (`4168`)
assigns "Q3 RoPA refresh" (`--capability pdpl-compliance-specialist`) to
Munira (`4124`), who pairs `1800-PRIV-4124` and asks the agent to draft the
processing-activity delta from the knowledge base's PDPL material before
walking the entries herself. She submits, and the lead stamps the refresh.

> **Gate (human):** Jumana Al-Saleh `4168` — `opendmo task move <id> --to done`

An empty assets file was never a missing feature. It was a department
waiting to declare what it owns.

## 50. The refusal that writes the fix

The NDMO assessment needs a privacy eye inside governance's own tasks.
Khalid files "Privacy control mapping for the NDMO assessment" into
governance's backlog (`--capability ndmo-compliance-specialist`), and Wijdan
(`4170`), privacy's junior impact analyst, tries to pick it up:
`opendmo task move <id> --to assigned --employee 4170`. Refused, and the
refusal is a specification: she holds no agent row in the owning department,
and membership is nothing more or less than a row in its `agents.yaml`. So
write the row. On the hub, append to
`departments/data-governance-ndmo-compliance/agents.yaml`:

```yaml
  - id: 1200-GOVR-4170
    employee_id: "4170"
    capability_id: ndmo-compliance-specialist
    capacity: 1
    status: available
```

Sync, and the exact command that was refused now passes, character for
character. Wijdan drives the mapping, submits, and Tariq (`4144`) approves.
Her row in privacy's `employees.yaml` never moved: she gained membership in
governance, not authority there, and the org chart is exactly as it was.

> **Gate (human):** Tariq Al-Saif `4144` — `opendmo task move <id> --to done`

## 51. Two lead+ hands, one backlog card

Jawaher (`4123`) files "PDPL gap assessment: marketing mailing lists" into
privacy's backlog, and within the same minute both she and Jumana (`4168`)
move to assign it from their own machines. Jumana gets there first:
`opendmo task move <id> --to assigned --employee 4169`, sync, done, the card
is Sattam's. Jawaher's machine syncs, pulls that write, and then her own
assign command is refused with the rule spelled out: the task is at
`assigned`, and both `assign` and `pickup` are edges out of `queued` only.
There is no double owner, no lost card, no last-write-wins overwrite:
whoever's transition lands first changes the state, and every later actor is
judged against the state as it now is. Sattam (`4169`) runs the assessment,
submits, and Jawaher gets her stamp after all, on the edge that is actually
hers.

> **Gate (human):** Jawaher Al-Dawsari `4123` — `opendmo task move <id> --to done`

## 52. The annual submission: four departments, four stamps

The NDMO annual compliance submission is one card that makes other cards.
Khalid (`4105`) files "NDMO annual compliance submission" into his own
backlog (`--department data-governance-ndmo-compliance --capability
ndmo-compliance-specialist`) and assigns it to Noura (`4106`), who starts it
and fans the evidence out, filing one task into each
holding department's backlog: "Masking evidence for the annual submission"
into classification (`--capability data-masking-retention-specialist`),
"RoPA excerpt for the annual submission" into privacy
(`--capability pdpl-compliance-specialist`), and "Stewardship attestation
for the annual submission" into the federated network
(`--capability data-steward`). Each department answers with its own hands:
Atheer (`4166`) picks up the masking evidence, submits, and Lubna stamps it;
Munira (`4124`) picks up the RoPA excerpt, submits, and Jumana stamps it;
Hamzah (`4191`) picks up the attestation, submits, and Mishal stamps it.

> **Gate (human):** Lubna Al-Sudairi `4164` — `opendmo task move <id-2> --to done`

> **Gate (human):** Jumana Al-Saleh `4168` — `opendmo task move <id-3> --to done`

> **Gate (human):** Mishal Al-Ruwaili `4139` — `opendmo task move <id-4> --to done`

Mohammed (`4102`) watches the whole fan-out from one screen,
`opendmo board show --filter downstream`, because every one of these
departments escalates into his. Noura folds the three finished pieces into
the submission, cites their task ids in her log entry, and submits; Khalid
stamps the fourth and final gate.

> **Gate (human):** Khalid Al-Qahtani `4105` — `opendmo task move <id-1> --to done`

Read the trail back and the submission audits itself: four departments, four
human approvers, every transition attributed, and not one meeting on any
calendar.

---

**Part IV. The edges of the law (53-68)**

Authority boundaries walked deliberately: who may not do what, and why the
refusal names its rule. Second hats, capacity dials, workflow-law edits,
broken data healed through the front door, and the CDO office at the top.

## 53. Junior and senior are titles, and the law cannot see titles

The org ladder has exactly three rungs: member, lead, manager. Job titles live
on the business card, not in the law. Rayan (`4142`), Junior Strategy &
Performance Analyst, files work into his own department's backlog:

```bash
opendmo task add --title "Refresh the quarterly KPI baseline" \
  --department cdo-office-data-strategy-performance \
  --capability data-strategy-performance-manager
```

Then he tries to hand it to Lina (`4141`): `opendmo task move <id> --to assigned
--employee 4141`. Refused: `assign` is `by: lead+` in the owning department,
and his `employees.yaml` row says `authority: member`. Sara (`4103`), Senior
Data Strategy & Performance Advisor, tries the identical move from her machine
and gets the identical refusal, word for word: her Senior title is a band, her
authority row also says `member`, and the kernel reads only the row. Mohammed
(`4102`), the department's lead, makes the same move and it lands on Lina.
Three people, one command, and the outcome split exactly where
`employees.yaml` splits: authority, never title. The junior who filed it and
the senior who advises the CDO are equals in front of this edge.

## 54. Where the self-approval line actually sits

Everyone knows you cannot approve your own work. Check what the law really
says. Salwa (`4181`), Senior Dashboard Developer, files "Rebuild the adoption
metrics page" into bi-analytics-data-value (`--capability
dashboard-reporting-developer`), picks it up herself (the `pickup` door,
`by: department`), starts, and submits. Then she tries `opendmo task move <id>
--to done` on her own submission. Refused, and the refusal names the rule:
`approve` is `by: lead+` in the owning department, she is a member. So far the
folklore holds. Now Fares (`4180`), the BI & Analytics Lead, runs the same
loop on his own card: files with `--capability bi-analytics-manager`, picks
up, starts, submits, and approves his own work to `done`. It passes.

> **Gate (human):** Fares Al-Shubaili `4180` — `opendmo task move <id> --to done`

The shipped law gates `approve` on authority and on being human, and on
nothing else: there is no separation-of-author-and-approver clause in
`knowledge-base/workflows/task.yaml`. The office enforces the text of its law,
not the spirit anyone assumed. An office that wants four eyes writes the rule
into the yaml; until then, the self-approval line sits exactly at `lead+`, and
scenario 12 shows how to move it.

## 55. Filing grants nothing, and a lead's authority does not travel

Creation is open: anyone files work anywhere. Tariq (`4144`), the Data
Governance Lead, files into a department that is not his:

```bash
opendmo task add --title "Profile the null rates on the citizen-address table" \
  --department data-quality-management --capability data-quality-engineer
```

Then he tries to assign the task he just created: `opendmo task move <id> --to
assigned --employee 4113`. Refused, twice over in one message: `by:` resolves
in the task's OWNING department, data-quality-management, where Tariq holds no
agent row at all, and the lead authority on his `employees.yaml` row is homed
in data-governance-ndmo-compliance, so it counts for nothing here. Being the
author of a task is not a role the law recognizes; there is no creator
privilege anywhere in `task.yaml`. Bader (`4152`), the Data Quality Lead,
assigns it to Turki (`4113`) and it lands. The task Tariq filed gets worked,
just not by his hand: filing is a gift, not a claim.

## 56. The CDO sees everything and may touch almost nothing

Huda (`4110`) files "Backfill lineage for the census extracts" into her own
department (`--capability data-catalog-glossary-specialist`), Yousef (`4109`)
picks it up, starts, and submits. On Abdullah Al-Rashid's machine (`4101`),
the card is right there: every department's derived escalation flows into the
CDO office, so his downstream sweep carries the whole Board. He tries to stamp
it: `opendmo task move <id> --to done`. Refused: `approve` is `by: lead+` in
the owning department, data-catalog-metadata-lineage, and his manager
authority is homed in cdo-office-data-strategy-performance. The escalation
graph grants visibility; it never grants authority. Those are two different
instruments and they do not leak into each other. Waleed (`4148`), the
Metadata & Lineage Lead, approves it.

> **Gate (human):** Waleed Al-Hamdan `4148` — `opendmo task move <id> --to done`

The top of the org can watch every card in the office move, and cannot move a
single one outside his own department. That asymmetry is not a gap: it is the
design, and the refusal text says so.

## 57. The lead's agent can send work back, and cannot wave it through

Two edges leave `review`, and only one of them is marked `human: true`. Marwan
(`4173`) files "Draft the hospital-network sharing agreement" into
data-sharing-interoperability (`--capability
data-sharing-agreement-specialist`). Bushra (`4174`) picks it up, starts,
submits. Afnan (`4172`), the Data Sharing Lead, pairs her agent and delegates
the review:

```bash
opendmo employee ask 1900-SHAR-4172 "Task <id> is missing the retention clause. Send it back to in-progress with the tasks.update tool and say why."
```

The move passes: `rework` is `by: lead+` and carries no `human: true` flag, so
an agent tool may cross it when its human qualifies. Bushra reworks and
resubmits. Afnan asks the same agent to approve it to `done`, and the kernel
refuses: `review -> done` is `human: true`, uncrossable from any agent tool
under any pairing, and the error names the exact command the human must run.
Same actor, same authority, adjacent edges: the only difference between the
move that passed and the move that failed is one flag in `task.yaml`. Afnan
runs the stamp herself.

> **Gate (human):** Afnan Al-Rajhi `4172` — `opendmo task move <id> --to done`

## 58. A lead abroad is a member

Scenario 3 gave a member a second hat. Give one to a lead and watch what does
not travel. On the hub, append to
`departments/data-catalog-metadata-lineage/agents.yaml`:

```yaml
  - id: 1300-CTLG-4139
    employee_id: "4139"
    capability_id: data-lineage-documentation-specialist
    capacity: 2
    status: available
```

Sync. Mishal (`4139`), the federated network's lead and its steward, now
holds two hats, and `opendmo employee agents` on his machine shows both. In the
catalog he can do what any member can: he picks up Huda's (`4110`) backlog
item "Document lineage for the vehicle-registry feeds", starts, submits. Then
he tries to approve a catalog card sitting in review and is refused: `approve`
is `by: lead+` in the owning department, and his lead authority lives on his
`employees.yaml` row in federated-data-governance-network. The agent row
bought him membership in the catalog, nothing more: authority is org-chart
data, homed where the human is homed, and no agents.yaml line can mint it.
Back home the same Mishal stamps reworks and approvals all day (scenario 8).
Waleed (`4148`) approves the catalog card.

> **Gate (human):** Waleed Al-Hamdan `4148` — `opendmo task move <id> --to done`

## 59. Capacity and status are dials on the dashboard, not locks on the door

Every agent row carries `capacity` and `status`, and neither is a wall. Deem's
row (`1100-CDOO-4143`) says `capacity: 2`. Mohammed (`4102`) assigns her three
PMO tasks in a row (`--capability dmo-pmo-coordinator`, filed into the CDO
office backlog first). The third assign passes like the first: capacity, like
`wip_limit`, is displayed pressure, never enforcement, and the Board now shows
Deem (`4143`) carrying three against a line of two. The Board's workload footer on
her machine reads `1100-CDOO-4143 3/2` — displayed pressure the way scenario
14's wip line is: advisory, never a wall (doctor's advisory surface covers
department wip; per-agent load lives on the Board). Now on the hub, flip her row
in `departments/cdo-office-data-strategy-performance/agents.yaml` to
`status: unavailable` and sync: `opendmo employee agents` and the Board wear the
new status, and every transition still obeys exactly the same workflow law as
before. The two fields tell people where the pressure is; the only hard walls
in this office are the `by:` lines and the org data behind them. Revert the
status when the point is made.

## 60. Tightening the wip line does not tighten the law

The comment in every `department.yaml` says it plainly: `wip_limit` is "the
Board's work-in-progress pressure line, displayed, never enforced". Test that
the kernel keeps its word under a hostile setting. On the hub, edit
`departments/data-quality-management/department.yaml`: `wip_limit: 7` becomes
`wip_limit: 2`. Sync. Now flood it: file three tasks into the quality backlog
with matching capabilities, and Bader (`4152`) assigns one to Shahad (`4154`,
`--capability data-quality-analyst`), one to Muath (`4155`, `--capability
data-quality-engineer`), and picks up the third himself with his real hat riding the move (`--capability data-quality-manager` — his agent row is the manager capability, and pickup with a mismatched capability would leave him unable to act, scenario 34's lesson). All three start.
Three active cards against a line of two, and not one move was refused: the
Board paints the pressure, `opendmo board show` carries the over-limit headline,
and `opendmo employee doctor` on Fahad's machine (`4111`) returns the advisory
warning with exit code zero. Compare that to any authority violation in this
suite, which refuses loudly and instantly. The office draws a clean line
between pressure (told to humans, decided by humans) and law (held by the
kernel). Revert the limit and the warning evaporates on its own.

## 61. A new state in the law, and the old shortcut dies with it

Governance wants a verification step before anything closes. The law is data,
so the change is an edit, not a release. On the hub, in
`knowledge-base/workflows/task.yaml`, extend the states line and replace the
approve edge:

```yaml
states: [queued, assigned, in-progress, review, verification, done]
```

```yaml
  - { from: review, to: verification, action: verify, by: lead+ }
  - { from: verification, to: done, action: accept, by: manager, human: true }
```

(The old `{ from: review, to: done, action: approve ... }` line is removed;
`review_states` becomes `[review, verification]`.) Sync. Haifa (`4145`) picks
up "Annual NDMO control self-test" from the governance backlog
(`--capability ndmo-compliance-specialist`), starts, submits. Tariq (`4144`)
reaches for the old muscle memory, `opendmo task move <id> --to done`, and is
refused: no transition from `review` to `done` exists in this workflow, and
the refusal lists the edges that do. He runs the edge that is real,
`--to verification` (lead+), and then the close is manager-only and human:
Khalid stamps it.

> **Gate (human):** Khalid Al-Qahtani `4105` — `opendmo task move <id> --to done`

One edit added a state, retargeted the human gate, and revoked a shortcut
office-wide, with no restart anywhere. Revert the file after the run so the
rest of the suite meets the shipped law.

## 62. You cannot edit a state out from under a live task

Dalal (`4160`) assigns "Merge the duplicate supplier golden records" to Bandar
(`4118`, `--capability master-data-specialist`); he starts and submits, and
the card sits in `review`. Now the hub admin, deciding reviews are theater,
edits `knowledge-base/workflows/task.yaml` to delete the state outright:

```yaml
states: [queued, assigned, in-progress, done]
```

```yaml
  - { from: in-progress, to: done, action: finish, by: lead+, human: true }
```

(The submit, approve, and rework edges are removed; `review_states: []`.) The
edit syncs, and Bandar's card is now stranded in a state its own workflow no
longer has. The Board does not hide it and does not crash: it shows the card
broken with the reason spelled out, every transition out of it is refused (no
edge leaves a state that does not exist), and this time doctor does not
advise, it fails: `opendmo employee doctor` on Bandar's machine exits nonzero
naming the task file and the missing state, the exact "real fault" scenario 14
promised would fail loudly. The front door out is the honest one: revert the
workflow edit on the hub, sync, and the card is whole again; Dalal approves
it.

> **Gate (human):** Dalal Al-Fawzan `4160` — `opendmo task move <id> --to done`

The lesson is an ordering rule: drain a state before you delete it, and run
doctor before you push. The law is editable; live work is not collateral.

## 63. A hand-edited capability, quarantined and re-scoped

Scenario 17 broke a task's owner; break its capability instead. Lubna
(`4164`) assigns "Access review for the payroll share" to Hessa (`4121`,
`--capability data-access-governance-specialist`). On the hub, hand-edit the
task file under `system/tasks/`: set `capability_id:
data-masking-retention-specialist`, which is Sultan's (`4122`) trade, not
hers. Sync. The Board quarantines the card with the reason written out: the
owner `4121` holds no agent with the task's capability in the owning
department, so the owner cannot act on it. Hessa's `start` is refused with the
same teaching text, which also names the exit: a manager in the owning
department repairs it riding a declared edge. Majed (`4120`) takes the same
door Khalid took in scenario 17, this time re-scoping instead of re-owning:

```bash
opendmo task move <id> --to in-progress --employee 4121 --capability data-access-governance-specialist
```

(The heal door opens on the owner flag — naming Hessa herself keeps the
card hers while the capability rides the same write.) The task is healthy
again, still Hessa's, and the audit trail carries the
repair as one attributed transition. Hand-edits do not get silently absorbed
and do not get silently dropped: they get named, refused, and fixed in the
open.

## 64. Seeing a card and qualifying to stamp it are different filters

The Board's filters answer authority questions before anyone tries a move.
Build one review card: Sattam (`4169`) files "PDPL consent-record audit" into
personal-data-protection-privacy (`--capability pdpl-compliance-specialist`),
Munira (`4124`) picks it up, starts, submits. Now ask the same question from
four machines with `opendmo board show --filter approvals`. Jumana (`4168`),
privacy's lead: the card is there, the one human gate she qualifies for.
Munira: empty, she is a member, and the filter reads the same `lead+` line the
kernel enforces, so it never advertises a stamp she cannot make. Deem
(`4143`), member in the CDO office: empty too, and the privacy card appears
nowhere on her board at all, since downstream opens at lead+ and membership in
the top department alone shows nothing. Mohammed (`4102`): his downstream
sweep SHOWS the card (privacy escalates into the CDO office) but his approvals
filter still excludes it, because he holds no authority in the owning
department. Seeing is not signing, and the two filters encode the difference.
Jumana closes it, and her approvals view empties on its own, computed, not
cleared.

> **Gate (human):** Jumana Al-Saleh `4168` — `opendmo task move <id> --to done`

## 65. The top of the graph is a fact in the data

Escalation is derived: a department escalates to the home department of its
manager's `reports_to`. Test the derivation with an edit that changes the data
but not the answer. On the hub, in
`departments/data-classification-protection/employees.yaml`, repoint Majed's
row (`4120`) from `reports_to: ["4102"]` to `reports_to: ["4101"]`. Sync, run
`opendmo employee doctor`: green, and every board is byte-identical to before.
Nothing moved because `4102` and `4101` share a home,
cdo-office-data-strategy-performance, and escalation points at the home
department, not at the person. Now read the top from below and from the top
itself: on Hessa's machine (`4121`), `opendmo board show --filter upstream` shows
one headline, the CDO office, before and after the edit. On Reem's machine
(`4104`), a member of that office, the same filter shows nothing at all: her
department's manager is Abdullah Al-Rashid (`4101`), whose `reports_to` is the
one empty list the org allows ("[] only at the very top"), so there is nowhere
above to point. The office has a top because one row says so, and scenario 18
already showed what happens if that row points back down. Revert Majed's line.

## 66. The hub has a door, and doctor stands at it

Hub commands are not office commands. Sara (`4103`) tries `opendmo hub doctor`
from her machine and hits the first wall: an employee machine has no hub
checkout at all (`no hub at ~/opendmo-hub`). The hub surface exists only
where the hub lives, and on that box a second, org-level gate waits:
`opendmo hub ...` is reserved for people homed in opendmo-administration
(`departments/opendmo-administration/employees.yaml`) — a department this
office ships EMPTY, which leaves the gate in bootstrap: whoever tends the hub
box holds it until scenario 92 seats a real admin. On the hub itself, that
caretaker is giving Noura (`4106`) a loan hat in privacy and pastes into
`departments/personal-data-protection-privacy/agents.yaml`:

```yaml
  - id: 1800-PRIV-4106
    employee_id: "4106"
    capability_id: pdpl-compliance-specialst
    capacity: 2
    status: available
```

Before anything syncs, `opendmo hub doctor` catches the slip: unknown capability
blueprint `pdpl-compliance-specialst`, with the file and the row named. Fix
the spelling to `pdpl-compliance-specialist`, doctor goes green, sync. On the
machines, `opendmo employee doctor` stays green and Noura's `opendmo employee agents`
shows the second hat; no machine ever saw the broken minute. Two doctors, one
truth, checked at the source before the office had to heal anything at the
edge.

## 67. The manager cannot do the work for you

Authority ladders up for `assign`, `approve`, and `rework`. It does not
ladder up for the doing. Fares (`4180`) assigns "Ship the executive adoption
dashboard" to Ziyad (`4133`, `--capability dashboard-reporting-developer`).
The deadline itches, so Shatha (`4132`), the department's manager, tries to
push it along herself: `opendmo task move <id> --to in-progress`. Refused:
`start` is `by: assignee`, the task belongs to `4133`, and manager outranks
nobody on an edge the law reserved for the owner. She waits; Ziyad starts it,
works, and later submits, and had she tried `--to review` on his in-progress
card the answer would be the same refusal from the same line. The ladder
climbs toward decisions, not toward other people's keyboards: a manager can
route work and judge work, and only the owner can perform it. Fares closes
the card on the edge that IS his.

> **Gate (human):** Fares Al-Shubaili `4180` — `opendmo task move <id> --to done`

The audit trail agrees, showing every start and submit signed by the
assignee and nobody else, and the one approval signed by the lead.

## 68. The agent is exactly its human

One command, two humans, two outcomes. Deem (`4143`) files "Consolidate the
initiative status notes" into the CDO office backlog (`--capability
data-strategy-performance-manager`), pairs her agent, and tries to delegate
the routing:

```bash
opendmo employee ask 1100-CDOO-4143 "Assign task <id> to employee 4142 with the tasks.update tool"
```

Refused at the kernel: `assign` is `by: lead+` in the owning department, and
the agent acts with the standing of its paired human, Deem, a member. The
agent inherits its human exactly: never more, and the refusal names the same
rule Deem would hear running the command herself. Mohammed (`4102`) pairs his
own agent, `1100-CDOO-4102`, and issues the identical instruction. It passes:
he is the lead, `assign` carries no `human: true` flag, and an agent tool may
cross any non-human edge its human qualifies for, the same split scenario 57
found between rework and approve. The task lands on Rayan (`4142`), and the
activity trail records the assignment with the human, the inferred agent, and
the department it resolved in. There is no agent identity to escalate, flatter,
or confuse: behind every tool call stands one seat on the org chart, and the
law reads the seat.

---

**Part V. The outward and structural faces (69-84)**

Sharing requests from other entities, open data and FOI cases, master and
reference data disputes, and architecture decisions, each crossing into the
departments that gate them.

## 69. A sharing request gets its own workflow

A formal request arrives from the Ministry of Transport: monthly vehicle-registration counts by region. The office ships a skeleton for exactly this, commented out. On the hub's checked-out office, uncomment `knowledge-base/workflows/data-sharing-request.yaml` and give it its law:

```yaml
name: data-sharing-request
states: [queued, assigned, drafting, review, agreed, done]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: drafting, action: start, by: assignee }
  - { from: drafting, to: review, action: submit, by: assignee }
  - { from: review, to: drafting, action: rework, by: lead+ }
  - { from: review, to: agreed, action: countersign, by: manager, human: true }
  - { from: agreed, to: done, action: deliver, by: assignee }
review_states: [review]
```

Ibrahim `4127` files the case:

```bash
opendmo task add --title "Sharing request: MoT vehicle-registration counts" \
  --department data-sharing-interoperability --capability data-sharing-agreement-specialist
```

On the hub, the task's file under `system/tasks/` gets one line, `workflow: data-sharing-request`, while the card still sits at `queued`, a state both workflows declare. Sync. Ibrahim picks it up, starts it into `drafting`, and puts his agent on the paper: `opendmo employee ask 1900-SHAR-4127 "Draft the sharing agreement for the MoT request from the knowledge-base sharing material, to system/output/sharing/mot-agreement-v1.md"`. He submits. Afnan `4172`, the lead, tries `opendmo task move <id> --to agreed` and is refused: `countersign` is `by: manager`, and lead is not manager. An adopted workflow may be stricter than the Board's default, and this one reserves the countersignature for Aisha `4126`.

> **Gate (human):** Aisha Al-Zahrani `4126` — `opendmo task move <id> --to agreed`

Ibrahim delivers, `opendmo task move <id> --to done`, an assignee edge with no stamp needed. The office just ran a six-state pipeline nobody coded, and the workflow file is the whole specification.

## 70. Refused on classification grounds

The Kingdom Credit Bureau asks for beneficiary-level welfare payment records. Marwan `4173`, the senior agreement specialist, picks the request out of sharing's backlog (a plain task under the default workflow: only cards pointed at the adopted file run its states), starts it, and the screening stops him cold: beneficiary rows look restricted, and sharing does not get to decide that alone. He hands the ruling to the department that owns classification:

```bash
opendmo task handoff <id> --employee 4121 \
  --department data-classification-protection --capability data-access-governance-specialist
```

Hessa `4121` starts her linked task, confirms the dataset is classified restricted under the classification policy, submits, and Lubna `4164`, the classification lead, approves the ruling.

> **Gate (human):** Lubna Al-Sudairi `4164` — `opendmo task move <id> --to done`

Back in sharing, Marwan drafts the refusal letter citing the ruling task's id and submits. Then he tries to close his own submission, `opendmo task move <id> --to done`, and the office refuses: `approve` is `by: lead+` in the owning department and he holds `member`. Afnan `4172` approves.

> **Gate (human):** Afnan Al-Rajhi `4172` — `opendmo task move <id> --to done`

The answer to the requester is no, and the Board holds the whole case: who asked, who ruled, who signed the no. A refused request leaves the same quality of record as a granted one.

## 71. A standard before an interface

Norah `4128` is building the health-exchange endpoint: her own card, filed into her own department (`opendmo task add --title "Health-exchange endpoint build" --department data-sharing-interoperability --capability api-interoperability-specialist`), picked up herself, started. Mid-build she hits the wall: there is no integration standard to build against. She files the gap where it belongs, straight into architecture:

```bash
opendmo task add --title "Entity data exchange standard for external APIs" \
  --department data-architecture-modeling --capability integration-standards-architect
```

Creation is open, so the card lands in architecture's backlog, not hers. Alia `4156` assigns it to Saad `4116`, the Integration / Data Standards Architect. Saad starts and drafts the standard under `output/`; beside him Nawaf `4159` compiles the endpoint conformance checklist through his agent, `opendmo employee ask 1500-ARCH-4159 "Compile a conformance checklist for external API endpoints from the knowledge-base integration material"`, junior work that feeds the senior draft. Saad submits, and Nasser `4114` approves.

> **Gate (human):** Nasser Al-Amri `4114` — `opendmo task move <id> --to done`

After a sync Norah reads the standard, logs the start of her build (`opendmo employee log standup --subject "endpoint build unblocked by <id>" --tags task`), and gets to work. Two departments, two cards, no handoff: a cross-department dependency is just ordinary work filed in the owner's backlog, and the requester keeps her own card the whole time.

## 72. A junior title is not an authority

Bushra `4174` files "Quarterly interface inventory for the interoperability register" into her own department's backlog (`--capability api-interoperability-specialist`), then tries to hand it to her colleague: `opendmo task move <id> --to assigned --employee 4175`. Refused: giving work to someone else is `assign`, `by: lead+`, and her row says `member`. The word Junior in her title is decoration the Board never reads; the ladder is member < lead < manager and titles are not on it. Suhail `4175` walks through the door that is open to him instead: `opendmo task move <id> --to assigned --employee 4175` from his own machine, the `pickup` edge, self-assignment by a department member. He starts, and `opendmo board show --filter mine` puts the card first on his screen. He compiles the inventory and submits, and Aisha `4126` approves.

> **Gate (human):** Aisha Al-Zahrani `4126` — `opendmo task move <id> --to done`

The same wall that stopped a mid-level member in scenario 5 stopped a junior here, with the same teaching text: authority is the only axis the Board measures.

## 73. A citizen's request works the pipeline

A citizen asks for the building-permit records of district 7. Omar `4129` files FOI-2291 into his department's backlog (`--department open-data-freedom-of-information --capability foi-officer`), and Nouf `4176` assigns it to Wafa `4130`, the Freedom of Information Officer. Raghad `4178`, the junior case officer, is eager and tries to start it herself, `opendmo task move <id> --to in-progress`: refused, `start` is `by: assignee` and the assignee is Wafa. Wafa starts, pulls the permit file, finds one section that belongs to another entity and marks it out of scope in the draft response, submits. Nouf approves the answer.

> **Gate (human):** Nouf Al-Muqrin `4176` — `opendmo task move <id> --to done`

The audit trail is the FOI record itself: filed, assigned, started, answered, approved, each line with a name, a time, and the authority it resolved under. When the citizen asks how their request was handled, the office reads the Board back to them.

## 74. Publication waits for privacy

Omar `4129` files "Publish the school-enrollment dataset to the Open Data Gallery"; Hamad `4131` picks it up and starts. The extract has student-level rows, and open data does not publish what privacy has not reviewed. He hands off the review:

```bash
opendmo task handoff <id> --employee 4125 \
  --department personal-data-protection-privacy --capability privacy-impact-rights-specialist
```

Salman `4125` runs the impact review on his linked task, prescribes aggregation to school-year level, submits; Jumana `4168`, the privacy lead, approves privacy's side.

> **Gate (human):** Jumana Al-Saleh `4168` — `opendmo task move <id> --to done`

Unlike scenario 16, Hamad's obligation did not end at the handoff: his card stays in-progress, waiting on the linked task, and the `handoff-to` ref on it says exactly what it waits for. He applies the aggregation, submits, and Omar approves the publication.

> **Gate (human):** Omar Al-Shammari `4129` — `opendmo task move <id> --to done`

Two human stamps, one dataset: privacy said how, open data said go, and the handoff links hold the two cards together as one decision.

## 75. The FOI clock

FOI answers carry statutory deadlines, so the case is filed wearing one. Wafa `4130` adds FOI-2317:

```bash
opendmo task add --title "FOI-2317: road-maintenance spend 2024" \
  --department open-data-freedom-of-information --capability foi-officer \
  --priority high --due 2026-07-20      # pick a date already behind the day you walk this
```

The case arrives late by design (the records office sat on it before it ever
reached the Board, and the statutory clock does not care). Raghad `4178`
picks it up herself and starts: her first case end to end, through the same
pickup door any department member holds. Every synced machine renders the
card `overdue` from the first sync, computed at render time, stored nowhere. She finishes the response and submits; the card adds `needs-approval` beside `overdue` the same computed way, because a `human: true` edge leaves `review`. On Nouf's machine, `opendmo board pending` opens the morning with exactly this approval waiting on her, and Nouf `4176` stamps it.

> **Gate (human):** Nouf Al-Muqrin `4176` — `opendmo task move <id> --to done`

Deadline pressure lived entirely in overlays and the pending queue. `cat` the task file: no `overdue`, no `needs-approval`, just `due: 2026-07-20` and a state history that beat the appeal.

## 76. Two systems, one golden record

Mishal `4139`, the data steward, spots CRM and ERP disagreeing on a supplier's legal name and files "Resolve golden record for supplier S-88213" into MDM's backlog (`--department master-reference-data-management --capability master-data-specialist`): stewardship files where the fix belongs. Bandar `4118` picks it up and starts. Before merging he needs a ruling on the system of record, so he files a second card into the catalog: `--department data-catalog-metadata-lineage --capability data-catalog-glossary-specialist`. Yousef `4109` picks that up, confirms ERP as the registered source in the Metadata Registry, submits, and Waleed `4148` approves the ruling.

> **Gate (human):** Waleed Al-Hamdan `4148` — `opendmo task move <id> --to done`

Bandar merges survivorship on the ERP fields and submits. Dalal `4160` sends it back, `opendmo task move <id> --to in-progress`, the `rework` edge: the merge note lacks evidence for the two CRM-sourced attributes he kept. Bandar attaches the field-level lineage, resubmits, and Dalal approves.

> **Gate (human):** Dalal Al-Fawzan `4160` — `opendmo task move <id> --to done`

One dispute, two departments, and every attribute in the golden record now has a citation the audit trail can walk back to a name.

## 77. One code retired, three boards ripple

Dalal `4160` assigns Lama `4119` the reference change: "Retire region code RG-09, merge into RG-04". Lama starts, updates the reference list, submits, and Dana `4117` approves the change.

> **Gate (human):** Dana Al-Salem `4117` — `opendmo task move <id> --to done`

A reference list has consumers, so done here is queued elsewhere. Lama files the ripple into the consumers' backlogs: one card into BI (`--department bi-analytics-data-value --capability dashboard-reporting-developer`, update the region filters on the Executive KPI Dashboard) and one into platform (`--department data-engineering-data-platform --capability data-engineer`, remap RG-09 in the pipelines). Basma `4162` tries to pick the BI card up to help: refused, `pickup` is `by: department` and she holds no agent row in bi-analytics. The ripple belongs to its consumers: Salwa `4181` picks it up in BI, and Abdulaziz `4186` takes the platform card the same way. Saud `4163` closes the loop with the change notice, `opendmo employee ask 1600-MDMR-4163 "Draft the RG-09 retirement impact notice for consumers, to system/output/reference-data/rg-09-notice.md"`. `opendmo employee doctor` stays green throughout: three departments touched, no reference dangling.

## 78. A model drafted, reworked, signed

Nasser `4114` files "Unified person conceptual model" into his own backlog (`--department data-architecture-modeling --capability data-modeler`) and assigns it to Amal `4115`. She starts and puts her agent on the first cut: `opendmo employee ask 1500-ARCH-4115 "Draft the person conceptual model: entities, keys, relationships, grounded in the knowledge-base modeling standards, to system/output/person-conceptual-model/v1.md"`. She reviews the draft herself, tightens the cardinalities, and submits. Alia `4156` sends it back on one finding, entity names off the office naming standard: the `rework` edge, lead authority. Amal renames, resubmits, and Nasser approves.

> **Gate (human):** Nasser Al-Amri `4114` — `opendmo task move <id> --to done`

Then the deliverable surface: `opendmo employee sign person-conceptual-model`, her name on the model, synced for every consuming department to read. Agent drafted, lead pressure-tested, manager stamped, human signed: four verbs, and each one ran on its own axis of the office.

## 79. The requester does not approve

Meshari `4161` wants architecture's eyes on MDM's supplier-hub model before go-live and files the review into architecture's backlog (`--department data-architecture-modeling --capability data-modeler`). Osama `4157` picks it up, reviews the model, writes his findings, and submits. Meshari has been watching the card from MDM, likes the findings, and tries to close it himself: `opendmo task move <id> --to done`. Refused: `by:` resolves in the task's owning department, the card lives in data-architecture-modeling, and Meshari holds no agent row there. Requesting work buys no authority over it. Alia `4156` approves.

> **Gate (human):** Alia Al-Nasser `4156` — `opendmo task move <id> --to done`

The wall is the point: a review would be worth nothing if the reviewed party could stamp it. The same line in `task.yaml` that lets a department run itself keeps everyone else's hands off its gavel.

## 80. An architecture decision goes up

Renad `4158` hits the fork while modeling exchange flows and files it: "Decide: API gateway vs point-to-point for entity exchanges" (`--department data-architecture-modeling --capability lead-data-architect`). Alia `4156` picks it up herself, drafts the decision record with both options costed, and submits. Nasser `4114` reads it and declines to decide alone: the choice binds sharing's interfaces and platform's pipelines, bigger than one department. Escalation is derived, never stored: architecture escalates to the home of its manager's `reports_to`, which is `4102` in the CDO office, and on Renad's machine `opendmo board show --filter upstream` already counts the card toward it. Nasser rides the rework edge with a context override:

```bash
opendmo task move <id> --to in-progress --employee 4102 \
  --department cdo-office-data-strategy-performance --capability dmo-director
```

The authority check runs in architecture, where he is manager and `rework` is `lead+`; the card lands in-progress, owned by Mohammed `4102`, who holds the `dmo-director` agent in the CDO office. Mohammed weighs the options, writes the decision, submits, and Abdullah Al-Rashid `4101` stamps the ADR.

> **Gate (human):** Abdullah Al-Rashid `4101` — `opendmo task move <id> --to done`

One task walked the escalation graph the org chart drew, and the audit trail shows every rung: filed by a junior, drafted by a lead, lifted by a manager, decided at the top.

## 81. A dataset becomes an asset

Nouf `4176` files "Publish municipal-permits-2025 to the gallery" into her own backlog (`--department open-data-freedom-of-information --capability open-data-portal-specialist`) and assigns it to Zainab `4179`. Zainab starts, packages the extract, and writes the listing metadata; Yara `4177`, who curates the gallery, checks the listing and logs her review (`opendmo employee log review --subject "municipal-permits-2025 listing checked" --tags task`). Publication is ownership, so the gallery grows by one data row: on the hub's checked-out office, append to `departments/open-data-freedom-of-information/assets.yaml`:

```yaml
  - id: municipal-permits-2025
    name: Municipal Permits 2025
    type: dataset
    owner: "4177"
```

Sync: `opendmo office show` ticks the department's asset count up and `opendmo employee doctor` stays green, because the owner exists in `employees.yaml` and the asset id is unique office-wide. Zainab submits, and Omar `4129` approves the publication.

> **Gate (human):** Omar Al-Shammari `4129` — `opendmo task move <id> --to done`

From this moment "who owns municipal-permits-2025" has exactly one answer in exactly one file, and it is Yara.

## 82. A collection plan with a compile gate

The census refresh needs datasets collected from twelve municipal branches, and sharing owns the workflow for it (Aisha `4126` holds the `collection-plan` asset). On the hub, uncomment `knowledge-base/workflows/collection-plan.yaml` and declare:

```yaml
name: collection-plan
states: [queued, assigned, in-progress, compiled, review, done]
initial: queued
transitions:
  - { from: queued, to: assigned, action: assign, by: lead+ }
  - { from: queued, to: assigned, action: pickup, by: department }
  - { from: assigned, to: in-progress, action: start, by: assignee }
  - { from: in-progress, to: compiled, action: compile, by: assignee }
  - { from: compiled, to: review, action: submit, by: assignee }
  - { from: review, to: in-progress, action: rework, by: lead+ }
  - { from: review, to: done, action: approve, by: lead+, human: true }
review_states: [review]
```

Afnan `4172` files the plan into sharing; on the hub its task file gets `workflow: collection-plan` while it sits at `queued`; after a sync she assigns it to Bushra `4174`. Bushra starts and chases branches. With eight of twelve datasets in, she tries to submit straight to review: refused, the only edge out of `in-progress` goes to `compiled`, and the workflow put a compile step in her path on purpose. All twelve in, she compiles, then submits, and Afnan approves: unlike scenario 69's manager-only countersign, this adopted workflow left its stamp at `lead+`.

> **Gate (human):** Afnan Al-Rajhi `4172` — `opendmo task move <id> --to done`

Same kernel, different law: the office added a state on a Tuesday and the Board enforced it that afternoon.

## 83. Triage day in sharing

Requests arrive in bursts. In one morning Fahad `4111` files a DQ scorecard exchange with a sister agency, Shatha `4132` files an entity-portal dashboard embed request, and Ibrahim `4127` logs three inbound entity requests, one `--priority urgent`, all into data-sharing-interoperability's backlog. With the department's in-flight work the count is past `wip_limit: 7`, and on Aisha's machine `opendmo employee doctor` says so: an advisory warning, exit code zero. Pressure is displayed, never enforced. Aisha `4126` triages: the scorecard exchange to Ibrahim, the urgent request to Marwan `4173`, both plain assigns. Then she reads the transit-ridership request twice: that dataset is already published. Not sharing work, so she assigns it out in one atomic move:

```bash
opendmo task move <id> --to assigned --employee 4131 \
  --department open-data-freedom-of-information --capability open-data-portal-specialist
```

Hamad `4131` answers with the gallery link and the dataset's dictionary, submits, and Nouf `4176` approves.

> **Gate (human):** Nouf Al-Muqrin `4176` — `opendmo task move <id> --to done`

Triage was four moves: two assigns, one re-scope, and one advisory the doctor showed and nobody had to obey.

## 84. A standing feed, three departments, one thread

The National Statistics Office asks for a standing supplier master data feed. Afnan `4172` files the request into her own backlog (`--department data-sharing-interoperability --capability data-sharing-agreement-specialist`) and assigns it to Ibrahim `4127`, who starts and immediately needs two answers he does not own. First handoff, the scope:

```bash
opendmo task handoff <id-1> --employee 4118 \
  --department master-reference-data-management --capability master-data-specialist
```

Bandar `4118` starts his linked task and confirms which golden-record attributes and code sets may leave the entity. Working the scope he finds the second question, the contract, and hands off onward: `opendmo task handoff <id-2> --employee 4116 --department data-architecture-modeling --capability integration-standards-architect`. Saad `4116` writes the feed's API contract against the exchange standard, submits, and Nasser `4114` approves.

> **Gate (human):** Nasser Al-Amri `4114` — `opendmo task move <id-3> --to done`

Bandar submits his scope, and Dalal `4160` approves.

> **Gate (human):** Dalal Al-Fawzan `4160` — `opendmo task move <id-2> --to done`

Ibrahim folds both into the agreement and submits, and Aisha `4126` approves the standing arrangement.

> **Gate (human):** Aisha Al-Zahrani `4126` — `opendmo task move <id-1> --to done`

Now read the thread back: three tasks chained by `handoff-from` and `handoff-to` refs, three human stamps, each resolved in its own owning department. From Mohammed's machine (`4102`), `opendmo board show --filter downstream` had shown all three cards in one sweep the whole time: the office's outward face, visible from the top as a single piece of work.

---

**Part VI. The office at full scale (85-100)**

Whole-office days, sync storms, promotions and departures, the empty
administration department, agents drafting in parallel, and long audit
reads. The compositions that only a 91-seat office can produce.

## 85. Quarter-end: thirteen boards, one reader

The last day of the quarter, and every department owes a close-out item. Deem Al-Mutlaq (`4143`), junior PMO coordinator, files the whole checklist from her one machine, because creation is open (scenario 4's rule) and filing needs no standing anywhere:

```bash
opendmo task add --title "Q2 close: strategy scorecard" --department cdo-office-data-strategy-performance --capability data-strategy-performance-manager
opendmo task add --title "Q2 close: compliance evidence pack" --department data-governance-ndmo-compliance --capability ndmo-compliance-specialist
opendmo task add --title "Q2 close: glossary coverage report" --department data-catalog-metadata-lineage --capability data-catalog-glossary-specialist
opendmo task add --title "Q2 close: quality scorecards" --department data-quality-management --capability data-quality-analyst
opendmo task add --title "Q2 close: model registry snapshot" --department data-architecture-modeling --capability data-modeler
opendmo task add --title "Q2 close: golden-record counts" --department master-reference-data-management --capability master-data-specialist
opendmo task add --title "Q2 close: access review extract" --department data-classification-protection --capability data-access-governance-specialist
opendmo task add --title "Q2 close: PDPL register update" --department personal-data-protection-privacy --capability pdpl-compliance-specialist
opendmo task add --title "Q2 close: sharing agreement ledger" --department data-sharing-interoperability --capability data-sharing-agreement-specialist
opendmo task add --title "Q2 close: portal publication log" --department open-data-freedom-of-information --capability open-data-portal-specialist
opendmo task add --title "Q2 close: dashboard usage report" --department bi-analytics-data-value --capability dashboard-reporting-developer
opendmo task add --title "Q2 close: pipeline run ledger" --department data-engineering-data-platform --capability data-engineer
opendmo task add --title "Q2 close: stewardship coverage" --department federated-data-governance-network --capability data-custodian
```

Thirteen replies, thirteen owners named `backlog:<department>`. She syncs. Then each department's junior takes their own card through scenario 5's second door, pickup, open to any member of the owning department: Rahaf (`4147`) on the governance machine runs `opendmo task move <id> --to assigned --employee 4147` and then `--to in-progress`, and the same two commands run for Rayan (`4142`), Jood (`4150`), Shahad (`4154`), Renad (`4158`), Basma (`4162`), Naif (`4167`), Thamer (`4171`), Bushra (`4174`), Zainab (`4179`), Hattan (`4182`), Abdulaziz (`4186`), and Dhai (`4190`), each on their own machine, each as themselves. Now the reading. On Abdullah Al-Rashid's machine (`4101`), `opendmo board show --filter downstream` sweeps all thirteen departments on one screen, grouped by state, because every department's derived escalation lands in the CDO office. Note the department that is not there: opendmo-administration has no manager, so it has no derived escalation edge and no cards. On Rayan's machine (`4142`, member), `--filter mine` shows his one card and `--filter upstream` shows nothing at all: his home IS the CDO office, the top of the graph, and a headline is only for departments you cannot already read in full (contrast Renad in scenario 80, whose upstream showed this office from below). On Rahaf's machine (`4147`, governance), the same filter DOES show the single CDO headline: counts only. Same graph, two horizons, and the whole quarter's workload became visible without one status email.

## 86. The junior's door races the manager's hand

Scenario 51 raced two lead+ assigns; this one races the backlog's two
different doors against each other. Turki Al-Malki (`4113`) files
"Vehicle-registry completeness checks are failing" into his own department
(`--department data-quality-management --capability data-quality-engineer`)
and syncs. Then the window: Muath (`4155`), a junior, reaches for the card
through the pickup door at the same moment the manager routes it through the
assign door:

```bash
opendmo task move <id> --to assigned --employee 4155    # Muath, taking it himself (pickup)
opendmo task move <id> --to assigned --employee 4153    # Fahad `4111`, assigning Rana, same window
```

Both moves are legal where they run: pickup is `by: department` and Muath is
a member; assign is `by: lead+` and Fahad is the manager. One sync reaches
the hub first — arrival order decides, not rank, so either can win the
evening you walk this. The loser's sync comes back with the race named on
the exact file: two machines raced this task, the hub's version won, rerun
your move if still needed. The rerun is refused with the rule spelled out:
both doors ride a `queued → assigned` edge, and the task is no longer at
`queued`. Rank does not win races — the hub does, and it judges every
arrival against the state as it now is. Exactly one owner holds. Note what
the trail keeps: each machine logged its own transition before the race was
judged, and append-only logs merge without refereeing, so both attempts sit
on the trail while the task file's history carries the one that stood. The
loser reads `opendmo board show`, sees the card already in the winner's
hands at `assigned`, and moves on to the next card. The race that quietly
hands one piece of work to two people in a shared-spreadsheet office
resolves here to a named winner and a named rule.

## 87. Approve races rework

Salman Al-Ghamdi (`4125`) files "DSR response pack for June" (`--department personal-data-protection-privacy --capability pdpl-compliance-specialist`). Sattam Al-Mogren (`4169`), the senior specialist, picks it up, starts, submits to review. Then the ladder disagrees with itself in one minute: on her machine Jawaher (`4123`, manager) approves; on hers Jumana (`4168`, lead) sends a rework. Both edges leave `review` and both are hers to ride by authority. Jawaher's push wins the instant.

> **Gate (human):** Jawaher Al-Dawsari `4123` — `opendmo task move <id> --to done`

Jumana's sync comes back with the race named on the exact file — two machines raced this task, the hub's version won, rerun your move if still needed — and the rerun is refused with the rule: rework rides `review → in-progress`, and the task now sits at `done`, a state with no outgoing edges in the task workflow. Note the symmetry before you move on: had the rework won the push, the approve would have been the refused move, because `review` would already have been left behind. The hub picks a winner; the law refuses the loser; the trail shows one transition, not a fight.

## 88. A promotion is one word

Layla (`4112`) files "July completeness scorecard" (`--department data-quality-management --capability data-quality-analyst`). Rana Al-Sheikh (`4153`), senior data quality engineer, tries to put it on Shahad's desk:

```bash
opendmo task move <id> --to assigned --employee 4154
```

Refused: giving work to someone else is assign, `by: lead+`, and Rana holds `member`. Senior is a title; the ladder reads the yaml, not the business card. Then the promotion, one word on the hub in `departments/data-quality-management/employees.yaml`: Rana's `authority: member` becomes `authority: lead`. Two leads in one department is fine, only `manager` is capped at exactly one. Sync, rerun the identical command: it passes. Shahad (`4154`) starts, submits, and Rana stamps her first approval.

> **Gate (human):** Rana Al-Sheikh `4153` — `opendmo task move <id> --to done`

Take stock of what one word bought her: assign, rework, approve. And what it did not touch: her agent row `1400-QLTY-4153` (capability is work, authority is org), her reports_to, and Fahad's manager seat. `opendmo employee doctor` on her machine stays green: the office recomputed everything else itself.

## 89. Faten's first day

A new junior modeler joins data architecture. On the hub, `departments/data-architecture-modeling/employees.yaml` gains a row:

```yaml
  - id: "4192"
    name: Faten Al-Harthi
    title: Junior Data Modeler
    email: faten.alharthi@dmo.gov.sa
    authority: member
    reports_to: ["4157"]
    status: active
```

Sync. Faten joins a fresh machine with `opendmo employee create`, answering as herself; `opendmo employee doctor` comes back green. But `opendmo employee agents` lists nothing, and that is not an error: an employee row is a person, and membership in a department's working roster is an agent row, which she does not have yet. Her senior, Osama (`4157`), files "Conceptual model refresh: permits domain" (`--department data-architecture-modeling --capability data-modeler`), and Faten tries to take it: `opendmo task move <id> --to assigned --employee 4192`. Refused: pickup is `by: department`, a department member is an agent row in the owning department, and `4192` has none. The refusal names her missing standing, not her missing tenure. So `departments/data-architecture-modeling/agents.yaml` gets her second row:

```yaml
  - id: 1500-ARCH-4192
    employee_id: "4192"
    capability_id: data-modeler
    capacity: 2
    status: available
```

Sync again: `opendmo employee agents` shows `1500-ARCH-4192`, the pickup passes, `opendmo employee switch 1500-ARCH-4192` pairs the hat, and she starts. She has her agent pull the modeling conventions from the knowledge base (`opendmo employee ask 1500-ARCH-4192 "Summarize our modeling conventions for a permits domain model from knowledge-base/"`), works, submits by late afternoon, and the lead closes her first day.

> **Gate (human):** Alia Al-Nasser `4156` — `opendmo task move <id> --to done`

Hired in the morning as one yaml row, refused before lunch by a rule that teaches, seated by a second row, done by close with a human stamp.

## 90. Leaving well

Yara Al-Sharif (`4177`), senior open data portal specialist, leaves at month end. What she holds: one live task, "Refresh the gallery landing page", filed by Hamad (`4131`), assigned to her by Nouf (`4176`), started weeks ago; and one asset, added to `departments/open-data-freedom-of-information/assets.yaml` earlier in the quarter:

```yaml
  - id: gallery-style-guide
    name: Gallery Style Guide
    type: page
    owner: "4177"
```

The departure is a checklist, and every item is data — and the order matters, because her live card must reach a terminal state while she still holds the agent row that lets her act on it. One: the unfinished work leaves with a thread, not a shrug: `opendmo task handoff <id-1> --employee 4179 --department open-data-freedom-of-information --capability open-data-portal-specialist`. Zainab (`4179`) now owns a linked task at its initial state, and Yara's side carries the handoff-to ref forever. Two: Yara closes her own card — she submits it as transferred, the handoff ref pointing at the continuation, and Nouf stamps it before anything else changes.

> **Gate (human):** Nouf Al-Muqrin `4176` — `opendmo task move <id-1> --to done`

Three: the asset line's `owner: "4177"` becomes `"4131"`: Hamad owns the style guide, and scenario 11's invariant (every owner exists) stays whole. Four: her roster row's `status: active` flips to `inactive`. Do not delete the row: Raghad (`4178`) and Zainab both carry `reports_to: ["4177"]`, and `opendmo employee doctor`'s referential check would name every dangling reference the moment the id vanished. Repoint both to `["4176"]` and keep Yara's row as inactive history. Five: her agent row `2000-OPEN-4177` is removed from agents.yaml: membership ends, identity stays — and because her card went terminal in step two, no live task is left owned by a hat that no longer exists (run the checklist out of order and scenario 17's broken-owner quarantine is exactly what you get). Sync it all, doctor green everywhere. A week later Nouf forgets and runs `opendmo task move <id> --to assigned --employee 4177` on a new card: the assign lands — scenario 34's rule, the assign warns and the act refuses — but it lands LOUD, with the hire-later note naming the missing hat: Yara owns this task, but has no such agent in the department. The card sits unactionable until Nouf re-scopes it, and had Yara herself reached for it, every act would refuse her: no agent row, no standing. The office does not know she left; it knows exactly what she can no longer do, which is better. Zainab drives her side of the handoff (through the door with `--to assigned`, then start, submit) and Nouf stamps it.

> **Gate (human):** Nouf Al-Muqrin `4176` — `opendmo task move <id-2> --to done`

## 91. The reorg is one line

Leadership decides the federated stewardship network should report through governance, not straight into the DMO. The whole reorg is one edit on the hub, in `departments/federated-data-governance-network/employees.yaml`: Nada's (`4138`) `reports_to: ["4102"]` becomes `reports_to: ["4105"]`. Sync. Give the new geometry some traffic first: Hamzah (`4191`) files "Steward coverage map for Q3" (`--department federated-data-governance-network --capability data-steward`) and Ruba (`4189`) picks it up and starts. Now walk three machines. On Dhai's (`4190`, member): the upstream headline that read the CDO office yesterday now reads data-governance-ndmo-compliance, because her department escalates to wherever its manager's reports_to points, and that pointer moved. On Khalid's (`4105`): `opendmo board show --filter downstream` now carries the network's cards next to his own department's, work that was never his to see before breakfast. On Abdullah Al-Rashid's (`4101`): nothing lost, the network arrives through governance now, and the downstream sweep walks the whole chain to the top. No task moved, no agent row changed, no person changed homes: one line redrew a department's sky, because escalation is derived, never stored. `opendmo employee doctor` stays green on every machine: no cycle (scenario 18's guard stays quiet), still one manager per department, nothing dangling. Keep it or revert it: that is an org decision, and the office executes either.

## 92. Seating the empty department

opendmo-administration ships with `employees: []`, and the office lets you file into it anyway. Deem (`4143`) does:

```bash
opendmo task add --title "Rotate the office join file" \
  --department opendmo-administration --capability dmo-pmo-coordinator
```

The card lands at `queued`, owner `backlog:opendmo-administration`, and both doors out of the backlog are sealed. Pickup: Deem tries `opendmo task move <id> --to assigned --employee 4143` and is refused, she holds no agent row in opendmo-administration, and membership is an agent row. Assign: there is nobody to refuse, the department has no people at all, so no lead+ exists, and `by:` resolves in the owning department. `opendmo employee doctor` stays green through all of it: the empty roster is how this department ships (`opendmo hub create` seeds it interactively; a bare seed leaves it empty), and the card is legal data. An office can hold work at a door with nobody behind it: indefinitely, visibly, and by the rules. So seat someone. Reem Al-Anazi (`4104`) moves home: her row leaves `cdo-office-data-strategy-performance/employees.yaml` and lands in `opendmo-administration/employees.yaml`:

```yaml
employees:
  - id: "4104"
    name: Reem Al-Anazi
    title: DMO PMO / Executive Coordinator
    email: reem.alanazi@dmo.gov.sa
    authority: manager
    reports_to: ["4101"]
    status: active
```

The first admin is the department's manager, reporting to the office's root: the file's own comment says so. Her CDO office agent row `1100-CDOO-4104` stays where it is: home lives in employees.yaml, work lives in agent rows, so she keeps the PMO hat (scenario 3 in reverse). For the filed card she needs standing here too, so agents.yaml gets its first row ever:

```yaml
agents:
  - id: 3000-ADMN-4104
    employee_id: "4104"
    capability_id: dmo-pmo-coordinator
    capacity: 2
    status: available
```

Sync. Seating her also armed the gate: with opendmo-administration no longer empty, any JOINED identity on the hub machine that is not admin-homed is refused `opendmo hub ...` from now on (scenario 100 walks the CDO himself into that wall). The unjoined account keeps bootstrap standing by design: the gate is an org rail on identities, not a lock on the box — whoever holds the account holds the files. Reem joins the hub machine as herself and runs `opendmo hub doctor` there: green. Then the card: pickup, start, submit, and, since she is the department's manager and human, her own approve is legal under the written law.

> **Gate (human):** Reem Al-Anazi `4104` — `opendmo task move <id> --to done`

One seat means maker and checker are the same person. The law allows it and the trail shows it plainly, which is the standing argument for seating a second admin.

## 93. Three agents, one deadline

The quarter pack needs three sections by tonight, and three juniors put three agents on it in the same window, each from their own machine:

```bash
# Anas's machine
opendmo employee ask 1200-GOVR-4146 "Draft the compliance section of the Q2 pack from the NDMO material in knowledge-base/ and write it to system/output/q2-pack-compliance/v1.md"
# Aljohara's machine
opendmo employee ask 2100-ANYL-4183 "Draft the data-value section of the Q2 pack from knowledge-base/ and write it to system/output/q2-pack-value/v1.md"
# Hamzah's machine
opendmo employee ask 2300-FDGN-4191 "Draft the stewardship-coverage section of the Q2 pack from knowledge-base/ and write it to system/output/q2-pack-stewardship/v1.md"
```

Three agents draft in parallel, each reaching the same knowledge base through `knowledge-base.lookup` and each carrying a different capability blueprint in its system prompt, which is why three prompts of the same shape come back as three genuinely different sections: a policy analyst's, a value analyst's, a steward's. Then the human half: Anas (`4146`) reads his section, edits two paragraphs, and signs, `opendmo employee sign q2-pack-compliance`; Aljohara (`4183`) signs `q2-pack-value`; Hamzah (`4191`) signs `q2-pack-stewardship`. All three run `opendmo office sync` in the same minute, eat a "hub is busy" retry or two, and converge: each section exists exactly once on every machine. Lina (`4141`), assembling the pack in the CDO office, syncs and finds three signed sections waiting. Count the signatures: three, all human. The agents wrote everything and signed nothing: scenario 10's asymmetry, at scale.

## 94. A stricter law for the executive report

The eleven workflow skeletons ship commented out; the CDO office adopts one. On the hub, `knowledge-base/workflows/executive-report.yaml` is uncommented and given its law. Read the last edge before you sync:

```yaml
name: executive-report
states: [queued, drafting, review, published]
initial: queued
transitions:
  - { from: queued, to: drafting, action: assign, by: lead+ }
  - { from: queued, to: drafting, action: pickup, by: department }
  - { from: drafting, to: review, action: submit, by: assignee }
  - { from: review, to: drafting, action: rework, by: lead+ }
  - { from: review, to: published, action: approve, by: manager, human: true }
review_states: [review]
```

Lina (`4141`) files "Q2 executive data report" (`--department cdo-office-data-strategy-performance --capability data-strategy-performance-manager`) and syncs so the card exists on the hub; then, on the hub, the task's file under `system/tasks/` gets one hand-set line, `workflow: executive-report`, the same front-door file edit scenario 17 established: the card now lives under the stricter law, and the CDO office already owns this workflow as an asset (`executive-report`, owner `4102`). Sync. Mohammed (`4102`, lead) assigns it to Lina, `queued → drafting`; she asks her agent for a first draft (`opendmo employee ask 1100-CDOO-4141 "Draft the Q2 executive data report from knowledge-base/ and this quarter's board activity; write it to system/output/q2-report/draft.md"`), rewrites the top half herself, submits to review. Then the payoff. Mohammed, who approves things all over this office, runs `opendmo task move <id> --to published` and is refused: this workflow's approve is `by: manager`, he holds lead in the owning department, and the kernel reads the task's workflow, not the office's habits. Only one person qualifies.

> **Gate (human):** Abdullah Al-Rashid `4101` — `opendmo task move <id> --to published`

Two laws now run side by side in one office: the default task law lets any lead+ approve, the executive-report law names the manager and nobody else. The difference between them is four yaml lines, and the kernel executes whichever one the card names.

## 95. The storm and the stale screen

Run this the evening of scenario 85, while its thirteen cards are in motion. The thirteen juniors close their day in the same minute: each logs `opendmo employee log standup --subject "Q2 close: section done" --tags task` and runs `opendmo office sync`. Thirteen pushes, one hub: most machines eat "the hub is busy, sync again" at least once, a couple twice, and every retry converges: no entry lost, no entry doubled. Verify from two ends of the office: Rahaf (`4147`), who was in the storm, and Malak (`4187`), who sat it out and syncs after, both read the activity and see the same thirteen entries in the same order. The hub is one history, not thirteen opinions. Then the other half of the lesson. Saud (`4163`) never synced tonight. His board still shows the morning's counts, and nothing on his screen marks it stale: a machine that has not synced is not wrong, it is old: correct as of its last sync and silent about everything since. That silence is the failure mode: any decision made off that screen is a decision made this morning. One `opendmo office sync` later his counts jump to match everyone else's. Reads are exactly as fresh as your last sync, and only the sync can say so.

## 96. The hub goes dark for a minute

Layla (`4112`) files "Null-rate probe for the address register" (`--department data-quality-management --capability data-quality-engineer`) and syncs; Turki (`4113`) picks it up, starts, syncs: an ordinary morning. Then take the hub off the network for a few minutes: stop the hub VM, or pull its cable, the office does not care which. Turki keeps working and submits, `opendmo task move <id> --to review`: the move lands in his local layer and his own board shows `review`. His `opendmo office sync` fails with the hub named unreachable, and the move is not lost, it is unpublished. Shahad (`4154`) tries her own sync from another machine: the same named error, no corruption, no half-written state anywhere. On Bader's machine (`4152`), synced before the outage, the card still reads `in-progress`: consistent and stale, exactly what scenario 95 taught to expect. The hub comes back. Turki syncs, retries once if it is busy, Bader syncs, and every board agrees on `review`. Bader closes it.

> **Gate (human):** Bader Al-Aqeel `4152` — `opendmo task move <id> --to done`

Contrast with scenario 19: that was contention, many writers against a live hub. This is absence, and the office degrades to local-first work with delayed visibility instead of failing. The only thing an outage can do is make screens older.

## 97. Two edits, one file

Roster files are not activity logs, and this scenario is the proof. In the same window, on two machines: Dana (`4117`) gives Basma (`4162`) a second hat, appending to `departments/master-reference-data-management/agents.yaml`:

```yaml
  - id: 1600-MDMR-4162-REF
    employee_id: "4162"
    capability_id: reference-data-analyst
    capacity: 2
    status: available
```

while Dalal (`4160`) appends a row for Saud (`4163`) to the very same file:

```yaml
  - id: 1600-MDMR-4163-MDS
    employee_id: "4163"
    capability_id: master-data-specialist
    capacity: 2
    status: available
```

Both run `opendmo office sync`. Dana's push lands first. Dalal's sync comes back refused with the exact file named: two hand edits collided on the same lines of one yaml, and the office will not merge roster data silently. Scenario 19's self-healing convergence is for append-only activity; an agent row is law, and law does not auto-merge. The repair is human and small: Dalal syncs to take the hub's version, opens the file, finds Dana's row already sitting there, adds her own row again beneath it, and syncs clean. After the dust: `opendmo employee agents` on Basma's machine shows the new reference-data hat, Saud's shows his, and `opendmo employee doctor` is green everywhere. Logs merge themselves; rosters ask for a human hand; the refusal is the office telling you which is which.

## 98. A month read back from the trail

Run this late in the range, once the quarter's traffic exists. Fares (`4180`) puts the audit straight onto a junior's desk:

```bash
opendmo task add --title "June audit: Executive KPI Dashboard activity" \
  --employee 4182 --department bi-analytics-data-value --capability dashboard-reporting-developer
```

A `--employee` on add names the owner at birth — creation is open, so this is ungated by design (scenario 34's rule: the assign warns, the act refuses), and the card is born owned but still at `queued`. Hattan (`4182`) walks it through the door himself (`--to assigned`, the department edge, self-standing on a card already his), starts, and the whole job is reading. `opendmo task list` for every task that ever touched the dashboard; the task files under `system/tasks/` for the transition-by-transition record; the activity trail for actors, timestamps, human approvers, rework loops, and handoff links; and one line of `departments/bi-analytics-data-value/assets.yaml` for who owned `executive-dashboard` all month (Shatha, `4132`, unchanged). He writes the timeline to `system/output/audits/executive-dashboard-june.md`, and every line in it cites a trail entry: nothing comes from memory, nothing from interviews. Cross-check from another department: Njoud (`4149`) runs the same reads on the catalog machine and reconstructs the identical history, because the trail is synced truth, not somebody's notebook. Hattan submits, and Fares stamps the month closed.

> **Gate (human):** Fares Al-Shubaili `4180` — `opendmo task move <id> --to done`

A month of one asset's life reconstructs from reads alone. That is what it means for the audit trail to be part of the product.

## 99. One request, three departments, one thread

An FOI request walks the office. Wafa (`4130`) files it: `opendmo task add --title "FOI-2026-118: traffic-count data, Riyadh corridors" --department open-data-freedom-of-information --capability foi-officer`. Raghad (`4178`), junior FOI case officer, picks it up and starts, and the extract turns out to carry plate-level records: personal data, privacy's call, not hers. She hands off: `opendmo task handoff <id> --employee 4170 --department personal-data-protection-privacy --capability privacy-impact-rights-specialist`. Wijdan (`4170`) drives her side: start, assess, and the assessment says publish only a masked extract, which is masking work, so she spawns the third leg with a second handoff before submitting her own: `opendmo task handoff <id> --employee 4166 --department data-classification-protection --capability data-masking-retention-specialist`. Wijdan submits her assessment and her lead stamps it.

> **Gate (human):** Jumana Al-Saleh `4168` — `opendmo task move <id> --to done`

Atheer (`4166`) drives the masking task: start, submit. Lubna (`4164`, lead) sends one rework, the generalization thresholds are too loose, and Atheer resubmits. Now the refusal this thread earns: Wijdan, whose assessment demanded this work, tries to approve Atheer's resubmission herself and is refused: `by:` resolves in the task's owning department, and she holds no agent row in data-classification-protection. Standing does not travel with the thread. Lubna approves.

> **Gate (human):** Lubna Al-Sudairi `4164` — `opendmo task move <id> --to done`

Masked extract in hand, Raghad submits the original FOI task, and open-data's lead closes the loop.

> **Gate (human):** Nouf Al-Muqrin `4176` — `opendmo task move <id> --to done`

Read the thread back from any machine: three tasks, two handoff links, one rework, one cross-department refusal, three human stamps. Each department's board showed only its own end the entire time; only the trail holds the whole thread, and it holds all of it.

## 100. Closing the quarter

Run this last, on top of everything the range built. Abdullah Al-Rashid (`4101`) closes the quarter from his chair: `opendmo board pending` for what waits on him, `opendmo board show --filter approvals` for the gates he qualifies for, `--filter downstream` for every staffed department — fourteen now, opendmo-administration in the sweep since scenario 92 gave it a manager reporting to him (and the federated network arriving through governance, if scenario 91 stood) — `--filter blocked` for what needs unsticking before the books close. Then he reaches further than his standing goes: on the hub machine he tries `opendmo hub doctor`, and the office refuses the CDO himself: `opendmo hub ...` commands belong to people homed in opendmo-administration, and his home is the CDO office. Rank is not standing, here least of all. Reem (`4104`), seated in scenario 92, runs it from the hub machine instead: green, with wip advisories where the quarter's traffic crested past `wip_limit: 7`, findings to read, exit code zero. Her `opendmo hub board` puts the whole office on one screen from the hub's side of the glass. One review remains: Salwa (`4181`) had filed the Q2 dashboard refresh into her own department earlier in the week and picked it up herself; at dusk she submits, and her lead stamps the quarter's last card.

> **Gate (human):** Fares Al-Shubaili `4180` — `opendmo task move <id> --to done`

Every machine runs a final `opendmo office sync`, and every board agrees. The activity trail now holds the quarter end to end: who did what, as whom, in which department, under which workflow's law, with which human stamps, and where the handoff threads run. Thirteen staffed departments, one seated admin, ninety-two people, and not one status meeting. The Board was the meeting.

---

## Testing together

Pick a scenario. One of us opens the owner's machine, the other opens a
second seat (the manager, or the downstream department). Walk the steps;
after each move, both sync and run `opendmo board show` and confirm the same
state on both screens. When they disagree, that is the bug — and the activity trail says
who did what, when, and as whom.

## A note on the automated suite

The bash twins under this folder (`run.sh`, `0*.sh`) are remapped to the
noun-first CLI and the shipped cast, and last ran green on a live fleet
(2026-07-12). This document remains the primary protocol — the suite is the
regression floor for scenarios 1, 4+5, 6, 16, 19, and 20's mechanics.
