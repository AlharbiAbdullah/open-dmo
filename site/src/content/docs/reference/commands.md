---
title: Commands
description: The open-dmo command surface, in the TUI and on the CLI.
---

## TUI commands

Run `opendmo` to open the terminal UI, then use these:

| Command | What it does |
| --- | --- |
| `/board [mine\|upstream\|downstream\|blocked\|approvals]` | The task Board (bare `/board` opens the interactive kanban; a filter renders text) |
| `/pending` | Everything awaiting your action |
| `/approvals` | Approvals waiting on you |
| `/office` | Office structure summary (departments, managers, employee/agent/asset counts) |
| `/switch [<agent-id>]` | Show or set your paired agent |
| `/assign <task> employee:<id> [--department <id>] [--capability <id>]` | Authority-checked assign |
| `/take <task>` | Self-assign from the department backlog |
| `/handoff <task> employee:<id> --department <id> --capability <id>` | Hand work to another department |
| `/review <task>` | Move a task into review |
| `/done <task>` | Move a task to terminal (authority gates apply) |
| `/move <task> <state>` | The human-approval edge |
| `/sign <deliverable-id>` | Sign a deliverable (approver capability) |
| `/ask` | Switch to read-only mode (the default) |
| `/act` | Switch to write mode (shift+tab toggles ask/act) |

## CLI parity

The same office is reachable from plain commands, grouped into noun-first
namespaces, for scripts and quick checks:

```bash
# Hub (the admin box)
opendmo hub create                          # stand up the office hub
opendmo hub show [<hub-dir>]                # hub status page
opendmo hub board [<hub-dir>]               # every task in the office
opendmo hub employees [<hub-dir>]           # the full office roster
opendmo hub join-file [<hub-dir>]           # where the join file is
opendmo hub doctor [<office-dir>]           # verify the hub repo
opendmo hub update-packs [--yes]            # apply newer pack content

# Employee (your machine)
opendmo employee create [--join <office-join.yaml>]  # join the office
opendmo employee doctor                     # verify git, office, hub, llm
opendmo employee switch [<agent-id>]        # show or set your paired agent
opendmo employee agents                     # list agents
opendmo employee ask <agent-id> "..."       # one-shot question to an agent
opendmo employee sign <deliverable-id>      # sign a deliverable
opendmo employee log <action> [...]         # append to the activity log

# Office
opendmo office show                         # office structure summary
opendmo office sync [--shared]              # share your work, pull the office's

# Board & tasks
opendmo board show [--filter <mine|upstream|downstream|blocked|approvals>]
opendmo board pending
opendmo task add --title "..." --department <id> --capability <id> [--employee <id>]
opendmo task list
opendmo task move <id> --to <state>
opendmo task handoff <id> --employee <id> --department <id> --capability <id>
```

For example:

```bash
opendmo employee ask 2100-ANYL-4132 \
  "What's left on the payroll onboarding?"
```


