# open-dmo test environments

Ways to stand up an office and break open-dmo before real users do. The active
work is the Linux cloud env under `cloud/linux/`, built as four layers you
configure independently.

## The four layers (`cloud/linux/`)

Each layer is one clear thing. Stack them in order; reconfigure any one without
disturbing the others.

| Layer | Folder | What it is |
|---|---|---|
| L1 | [`hub-installation/`](cloud/linux/hub-installation/) | The pure hub: one VM, base pack + the shipped 13-department office, seeded directly. No people's machines. This is "install open-dmo". |
| L2 | [`user-installation/`](cloud/linux/user-installation/) | One blank VM you join by hand, to live the real end-user experience: install, join, configure, pair. |
| L3 | [`cast-machines/`](cloud/linux/cast-machines/) | The office goes live: one machine per shipped seat (or just the seats a scenario needs), each joined to the hub as that employee. Machines only — the office data ships with L1. |
| L4 | [`office-scenarios/`](cloud/linux/office-scenarios/) | The day-to-day operation: tasks created, on the Board, assigned, picked up, worked. A markdown protocol you and an agent walk together (`scenarios.md`), plus the automated bash run. |

```
L1 hub  ─►  L2 a user joins it  ─►  L3 the office is staffed  ─►  L4 the work flows
```

Data vs behavior is the line: the office data — 13 departments, 91 employees,
agents, assets — all ships with L1; L3 only decides which seats run on real
machines; L4 is what they do. Deleting the L3 machines leaves the hub exactly
as L1 made it.

Cost: e2-micro is ~$7/month each, billed by the second, so a test session is
cents. The full roster spreads across twelve regions (see the table in
`cast-machines/README.md`) because each region caps external IPs at 8; all
share the global VPC.

## The rest

| Folder | What it is |
|---|---|
| [`demo/`](demo/) | The story demo: L1 hub + five L3 seats + a Board seeded mid-week, ready to walk in front of an audience (`demo/walkthrough.md`). |
| [`entities/`](entities/) | Overlay offices (`alpha`, `beta`) kept as data references from earlier eras. |
| [`shared/`](shared/) | Pieces the cloud envs reuse: `join-employee.sh` and `cloud-init/` machine shapes. |

## Layout history

Until 2026-07 the envs were flat (`local-test-env/`, `cloud-linux-test-env/`,
`cloud-win-test-env/`). The Linux env was then rebuilt as the four-layer
`cloud/linux/` tree; the flat envs, the legacy multipass/Hetzner `vms/`
office, and the old shared `scenarios/` bash story were removed (git history
keeps them). A Windows env will be rebuilt from the Linux model when its
turn comes.
