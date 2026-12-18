---
title: How it works
description: The office model, the three-layer architecture, the Board, interaction modes, and autonomy tiers.
---

## One equation

```text
employee + capability + department = agent
```

An **employee** is a human. A **capability** is a passive blueprint on the shelf
(a prompt, its tools, the frameworks it cites). Pair an employee with a capability
inside a **department** (Data Governance, Data Quality, BI & Analytics, and so on)
and you get an **agent**: a working instance that helps that person. The org
chart lives on the employees themselves — each carries an `authority` of member,
lead, or manager plus a `reports_to`, with exactly one manager per department.
What a department owns (systems, dashboards, datasets, workflows) lives as
**assets**, each with one employee owner. The **Board** is where every task lives.

## Three layers, file-based, no daemons

```text
Personal laptop  (~/.open-dmo/)        — me.md, config.yaml, scratch/
       ↕   `opendmo office sync` (wraps git)
Knowledge hub  (git remote, inside the entity)
                                       — departments/, knowledge-base/,
                                         system/
       ↕   HTTP
LLM endpoint   (vLLM or Ollama, inside the entity)
```

The personal layer never leaves the laptop. The shared layer syncs with the rest
of the office through a git remote inside the entity. The LLM endpoint is
whatever OpenAI-compatible server the office already runs.

## Work flows on the Board

A manager assigns a task to an employee, or the employee takes one from the
department backlog. The employee's agent helps draft; the task moves through its
workflow (in-progress, review, done) with authority checks at each gated step. A task for
someone in another department is a handoff: a new linked task in that department.

`/board` shows what you own, what escalates into your department (derived from
your managers' `reports_to`), and what is waiting on your approval.

## Two interaction modes

- **`/ask`** is the default, and read-only.
- **`/act`** is explicit opt-in, and turns on write tools.

Every action logs back to the activity stream with the approving human and the
tier in force.

## Three autonomy tiers

- **Guarded** asks before every write.
- **Balanced** asks once per action-type per session.
- **Autonomous** acts freely after one handshake.

Destructive actions always confirm, regardless of tier.

## Cross-framework canonical map

`knowledge-base/cross-map.yaml` translates one canonical control across NDMO, NCA,
PDPL, DGA, and DAMA (two-tier: concepts plus specs). Deliverables cite the
canonical ID plus every framework's specific ID. When frameworks disagree, the
entity records its choice in `knowledge-base/entity-rulings.yaml`.

## Built from a forked engine

open-dmo is built from a fork of [pi](https://github.com/badlogic/pi-mono) (MIT), a
minimal TypeScript agent harness. The whole engine is vendored: the agent loop and
hooks, a multi-provider LLM API for any OpenAI-compatible endpoint, the terminal
UI, and the app shell (rebranded to `opendmo`). The fork strips the coding-agent
tool surface (no shell, no code editing) and adds the DMO layer: the office model,
the Board and workflow engine, modes, tiers, the activity log, the framework
knowledge base, the deliverable lifecycle, and hub sync.
