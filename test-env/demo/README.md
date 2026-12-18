# The demo environment — the opendmo story, live

A staged office you can walk into and demo end to end: a hub, five employee
machines, and a Board already mid-week — history in the done column, a review
waiting for a human stamp, work on the senior's desk, backlog to pick up, and
a cross-department handoff sitting with governance. Not a bare install: a
story with operations left open for you to perform in front of an audience.

Every seat also answers plain language: ask its paired agent "show me the
board" or "what's waiting on a human?" and it reads the office back from live
state. Reading is free, and in write-enabled mode the agent can move work
through the pipeline on your behalf, always within your authority. The one
line it will not cross is a human approval: review to done it refuses and
hands back to you.

This layer owns no infrastructure. The hub is L1
(`../cloud/linux/hub-installation`), the machines are L3
(`../cloud/linux/cast-machines`), both used as-is; what this folder adds is
the **story** — seeded by replaying real `opendmo` commands from the seat
machines, so the Board state, activity audit trail, and attribution are all
genuine — plus the scripts to stand it up, walk it, and tear it down.

## Run it

```bash
# once: MODEL_API_KEY in ../cloud/linux/hub-installation/.env (the office LLM)
./up.sh            # hub if missing + five seats + the story  (~10-15 min)
./ssh.sh           # log in as the drive seat; then walk walkthrough.md
```

| Script | What it does |
|---|---|
| `up.sh` | The whole demo in one command; idempotent (the seed skips an already-seeded office). |
| `seed-story.sh` | Replay the story onto the live office (up.sh runs it; standalone if the fleet already exists). |
| `story.sh` | The story itself, as a function — one source of truth for the seeder and the verifier. |
| `verify-local.sh` | Replay the story + every walkthrough beat against a sandboxed local hub: no VMs, no billing. Run after editing the story. |
| `ssh.sh [seat]` | Log into a seat as that employee (default: the drive seat). |
| `status.sh` | Hub, seats, and the Board at a glance. |
| `down.sh [--hub]` | Delete the five demo seats; `--hub` erases the office too (= story reset). |
| `GUIDE.md` | The full manual: setup, seats, free-play command reference, Q&A rules, troubleshooting, teardown. |
| `walkthrough.md` | The live performance, beat by beat. |

## The cast

Five shipped seats — four employees at work plus the senior you drive. The
office data (13 departments, 91 seats) already ships with the hub; these are
just the seats that get real machines.

| Seat | Who | Role in the story |
|---|---|---|
| `4157` | Osama Al-Turki, senior data modeler | **The drive seat** — your morning of work. |
| `4114` | Nasser Al-Amri, architecture manager | Created the week's work; stamps the human approvals. |
| `4116` | Saad Al-Bishi, standards architect | Assessed the source schema; his task is the done history. |
| `4159` | Nawaf Al-Rabiah, junior standards analyst | Mapped the standards; his task waits in review. |
| `4105` | Khalid Al-Qahtani, governance manager | Holds the cross-department sign-off. |

## The story on the Board

The architecture department onboarding the Ministry of Labor HR extract:

| State | Task | Left open so you can... |
|---|---|---|
| done | Assess the source schema | ...point at real history with a full audit trail. |
| review | Define the integration standards mapping | ...show the refusal (self-approve) then the manager's human stamp. |
| in-progress | Draft the conceptual data model | ...put your agent to work, submit to review. |
| assigned | Map the schema to platform standards | ...start your morning's assignment. |
| queued | Document the modeling decisions | ...pick work off the department backlog. |
| queued | Classification sign-off (handoff) | ...show governance driving its own linked thread. |

## Cost and care

Six e2-micro VMs (hub + five seats), billed by the second — a demo session
is cents, a forgotten fleet ~$42/month. `./down.sh` after the show.

Do not stop/start the hub VM: its external IP is ephemeral and every joined
seat's git origin carries it. For a high-stakes demo, reserve a static IP
first (the L1 README documents the sharp edge and the fix).

The story is lived state — tasks cannot be un-created, so `seed-story.sh`
skips an already-seeded office. Reset = `./down.sh --hub && ./up.sh`.
Deleting only the seats loses nothing: the story lives on the hub, and
re-provisioned seats rejoin mid-week.
