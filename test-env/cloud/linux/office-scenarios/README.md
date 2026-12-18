# Layer 4 — office scenarios (the day-to-day operation)

What the office looks like in motion. Tasks get created, land on the Board, get
assigned, picked up, worked, reviewed, approved, handed off. Layers 1-3 make the
office exist and staff it; this layer is the work flowing through it.

## The protocol: [`scenarios.md`](scenarios.md)

The primary artifact is a markdown file, a paragraph per scenario, written to be
walked by hand on the live office. It is for you and an agent to test the same
office at the same time: split the scenarios or walk one together, each driving
a different machine, and confirm the Board converges. No script to trust, just
`opendmo` commands you can both read and run.

One hundred scenarios in six parts: the ground rules (1–20), the value chain
in motion (21–36), governance and privacy (37–52), the edges of the law
(53–68), the outward and structural faces (69–84), and the office at full
scale (85–100). Together they put all 91 shipped seats to work. Every
`human: true` stamp carries an explicit `Gate (human)` line naming the seat
and the exact command, so an automated driver can inject the scripted human
move and keep the workflow running instead of stalling at each approval; grep
`Gate (human)` for the full list of injection points (88 across the suite).

## The automated check: `run.sh`

The bash suite gives a fast green/red on the live cast machines (from
`../cast-machines`), remapped to the noun-first CLI and the shipped cast
(4135/4186/4184/4105) and last run green on a live fleet 2026-07-12. The
markdown protocol above remains the richer surface; the suite is the
regression floor. Scenario 02 needs the office LLM and fails (not skips)
without it.

```bash
./run.sh            # all six
./run.sh 05         # one by number
```

| # | The operation it shows |
|---|---|
| 01 onboarding | machines joined, see their agents; activity syncs office-wide |
| 02 policy-signoff | a governance agent drafts a real policy (LLM), signed, visible everywhere |
| 03 cross-employee | a Board handoff across employees, gated by the governance manager |
| 04 concurrent-sync | all machines sync at once, no lost writes |
| 05 board | a task through assign -> in-progress -> review -> manager approval |
| 06 board-loop | the full loop including the authority gate |

`⚠` is a finding to look at; `✘` aborts.

## Prereqs, in order

```bash
../hub-installation/provision.sh              # L1: hub + shipped office (all the data)
../cast-machines/provision-cast.sh 4105 4106  # L3: machines for the seats in play (no args = all 91)
read scenarios.md                             # L4: the operation
```

The adapter reads the cast key from `../cast-machines/.keys` and finds each
machine by name across regions. The LLM defaults to OpenRouter
`deepseek/deepseek-v4-pro`; override with `MODEL_ENDPOINT` / `MODEL_ID`.
