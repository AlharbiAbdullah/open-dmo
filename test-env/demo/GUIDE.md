# The demo guide — zero to teardown

Everything you need to run the opendmo demo: stand it up, log in, drive it,
answer questions, tear it down. The scripted stage performance lives in
[`walkthrough.md`](walkthrough.md); this guide is the manual around it.

## 1. What you are demoing

A live office. One hub (the knowledge repo every seat syncs with), five
employee machines, and a Board already mid-week: real tasks in every state,
created and moved by real `opendmo` commands, with the audit trail to prove
it. The thesis on display: **every task is paired** — a human owns it, an
agent works it, and authority is data the office enforces, not convention.

## 2. First-time setup

```bash
gcloud auth login                                # billing-linked project "open-dmo"
cd test-env/cloud/linux/hub-installation
echo 'MODEL_API_KEY=<your key>' > .env           # the office LLM key (OpenRouter)
```

The release payload (`packages/coding-agent/binaries/`) builds automatically
on first provision if missing.

## 3. Stand it up

```bash
cd test-env/demo
./up.sh          # hub + five seats + the story   (~10-15 min from nothing)
./status.sh      # ready = hub row, five joined=yes, Board populated
```

`up.sh` is idempotent: rerun it any time; existing pieces are skipped and an
already-seeded office is left alone.

## 4. The cast, and how to sit at a desk

```bash
./ssh.sh         # the drive seat (default)
./ssh.sh 4114    # any other seat by number
```

Each lands you in a root shell on that machine, as that employee.

| Seat | Who | Why you would log in |
|---|---|---|
| `4157` | Osama Al-Turki, senior data modeler | **The drive seat.** Your morning of work. |
| `4114` | Nasser Al-Amri, architecture manager | Stamp approvals, assign work, rework reviews. |
| `4105` | Khalid Al-Qahtani, governance manager | Drive the cross-department sign-off. |
| `4116` | Saad Al-Bishi, standards architect | A teammate's view of the same Board. |
| `4159` | Nawaf Al-Rabiah, junior standards analyst | The seat whose task waits in review. |

## 5. The Board you start from

The architecture department is onboarding the Ministry of Labor HR extract:

| State | Task | Owner |
|---|---|---|
| done | Assess the MoL HR extract source schema | 4116 (history, full audit trail) |
| review | Define the integration standards mapping | 4159 (waiting on a human stamp) |
| in-progress | Draft the conceptual data model | 4157, you |
| assigned | Map the HR extract schema to platform standards | 4157, you (high, due soon) |
| queued | Document the HR extract modeling decisions | nobody — the department backlog |
| queued | Handoff: classification sign-off | 4105, in governance |

## 6. The performance

[`walkthrough.md`](walkthrough.md) is the script, one command per beat:

| Beat | Where | What it proves |
|---|---|---|
| 1 | 4157 | The Board is the office; nothing is staged by hand. |
| 2 | 4157 | Backlog pickup: taking work yourself needs no permission. |
| 3 | 4157 | Only the assignee starts their own task. |
| 4 | 4157 | The paired agent works through your seat, your attribution. |
| 5 | 4157 | The wall: self-approve refused, the refusal names the rule. |
| 6 | 4114 | The same command succeeds with manager authority; human-only stamp. |
| 7 | 4105 | Cross-department work is a linked handoff task, never a quiet transfer. |
| 8 | 4157 | Convergence + the audit trail: every move, every mover, every stamp. |

## 7. Operations you can perform freely

Nothing is scripted; any seat can do anything its authority allows. The
office grammar, noun first:

Look around:

```bash
opendmo board show                 # your Board: own, backlog, upstream, workload
opendmo board pending              # everything waiting on a human stamp
opendmo task list                  # every task, its state, owner, id
opendmo office show                # the office, departments, people
opendmo employee agents            # the agents paired to this seat
opendmo employee log               # the audit trail
opendmo employee doctor            # every check green on this seat
```

Or ask, don't type. `opendmo` with no verb opens the paired-agent session,
and the agent answers office questions from live state — no grammar to
memorize:

- "what's on my board?" / "show me the board"
- "what's waiting on a human?" / "what needs my approval?"
- "list every task" / "what's the state of the HR extract work?"
- "who is in this office?" · "what agents am I paired with?"
- "show me the audit trail" / "what happened recently?"

It reads the office, and in write-enabled mode (`/act`) it can move work
through the pipeline for you too, always checked against your authority. The
one move it refuses is a human approval (`review -> done`, `human: true`): it
names the rule and gives you the exact command to run yourself.

Move work:

```bash
opendmo task add --title "..." --department <id> --capability <id>   # backlog
opendmo task add ... --employee <id> --priority high --due 2026-07-20
opendmo task move <id> --to assigned|in-progress|review|done
opendmo task move <id> --to assigned --employee <id>                 # assign (lead+)
opendmo task handoff <id> --employee <id> --department <id> --capability <id>
opendmo office sync                # a move is local until you sync
```

Put agents to work:

```bash
opendmo employee ask 1500-ARCH-4157 "..."   # one-shot ask, this seat's agent
opendmo                                     # the full TUI session
```

Improvise safely: invent a new task live from the audience's suggestion,
assign it, and let the rules react. Refusals are part of the show — every
one names the rule it enforces.

## 8. The rules on display (audience Q&A)

- The org chart lives on employees: authority (manager / lead / member) and
  `reports_to` are data in `employees.yaml`. Escalation is derived, never
  stored.
- Workflow edges say who may move what: pickup is any department member,
  assigning others is lead+, `review -> done` is lead+ **and human-only** —
  an agent tool call can never stamp it.
- Agents are pure work assignments (employee + capability + department).
  A task's capability must match the owner's agent row.
- Cross-department work is a handoff: a new linked task in the target
  department, refs pointing both ways.
- A move is local until `office sync` pushes it; the hub is the shared
  truth every seat converges on.
- Everything is auditable: creation, every transition, and the named human
  approver on every gate land in the activity trail.
- The agent's writes are authority-gated, its approvals are not its to give:
  in read-only `/ask` mode the paired agent has no write tools at all; in
  write-enabled `/act` mode it can move work through the pipeline on its
  human's behalf, but a human-only transition (`review -> done`, `human: true`)
  it always refuses and hands back the command. An agent tool call can never
  stamp an approval.

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| A seat is unreachable or missing | `./up.sh` — recreates and rejoins just the missing seats. |
| Seats were deleted (cost saving) | `./up.sh` — the story survives on the hub; seats rejoin mid-week. |
| Hub was stopped/started | Its external IP changed; every seat's git origin broke. Repoint per seat (`git remote set-url origin opendmo@<NEW_IP>:opendmo-hub/office`) or rebuild. Do not stop the hub mid-demo. |
| Board looks stale on a seat | `opendmo office sync` — moves are local until synced. |
| Story edited, want it re-verified | `./verify-local.sh` — replays everything on a sandboxed local hub, no VMs, no cost. |
| Want a fresh story | `./down.sh --hub && ./up.sh` — the story is lived state; it cannot be un-lived on the same hub. |

## 10. Costs and teardown

Six e2-micro VMs, billed by the second: a demo session is cents, a
forgotten fleet ~$42/month.

```bash
./down.sh          # delete the five seats; story survives on the hub
./down.sh --hub    # delete everything (also = story reset)
```
