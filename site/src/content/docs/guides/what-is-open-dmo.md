---
title: What is open-dmo
description: An aware AI DMO office in your terminal, running a Saudi government Data Management Office as software.
---

open-dmo runs a Saudi government Data Management Office as software. Work lives on
a **Board**; every person in the office is paired with a capability-backed AI agent
that helps them move that work. Capabilities know the national frameworks (NDMO,
NDI, NCA, PDPL, DGA, SDAIA AI Ethics, DAMA DMBOK) end-to-end and produce the
deliverables a DMO owns.

Humans own the work, lead, and sign off. Agents help only when asked, and never
start work on their own.

## Why it exists

1. Every Saudi government entity must run a DMO aligned to 300+ specifications
   across NDMO, NDI, NCA, PDPL, DGA, and SDAIA AI Ethics.
2. Capability is uneven; smaller entities lack specialists.
3. The specialist work (drafting deliverables, mapping controls, generating
   evidence) is structured and well-suited to expert agents.
4. The DMO's coordination problem (cross-employee handoffs) is well-suited to a
   Board plus a shared activity log, without a real-time broadcast bus.
5. Existing DMO tooling is SaaS. Nothing is local-first, free, and auditable
   by government IT.

## Design principles

- **Local-first.** Runs on a local LLM endpoint (vLLM, Ollama, llama.cpp). No
  public internet at runtime.
- **Air-gap friendly.** Sync uses an entity-internal git remote; the engine is
  vendored source, not a supply chain.
- **Auditable.** Markdown config, YAML knowledge base, JSONL activity log —
  everything the office produces is plain text on the entity's own disks. Every
  action is logged with the approving human's ID and the tier in force.
- **File-based throughout.** No daemon, no central service, no multi-user state on
  a server. Just files plus load-at-prompt-time.
- **Office-blind by default, extensible per office.** Kernel code never names a
  capability, department, framework, or entity. The office profile is data.

## Next

- [How it works](/guides/how-it-works/) — the office model, the Board, modes, and tiers.
- [Install](/guides/install/) — stand up a hub and join it.
- [Commands](/reference/commands/) — the full command surface.
