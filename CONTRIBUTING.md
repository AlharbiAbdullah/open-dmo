# Contributing to open-dmo

open-dmo is a fork of [badlogic/pi-mono](https://github.com/badlogic/pi-mono)
(the pi coding agent) carrying a DMO office product on top of a vendored pi
engine. That fork shape drives most of the rules here.

## Philosophy

**The engine stays upstream's; the product lives in `src/opendmo/`.**

- Prefer NEW files under `packages/coding-agent/src/opendmo/` (and content
  under `packs/`). That code is ours and needs no upstream coordination.
- Touch upstream files (`packages/{agent,ai,tui}`, the rest of
  `packages/coding-agent`) only at minimal caller-level seams, and record
  every touch in `FORK-NOTES.md`. Upstream fixes arrive by cherry-pick;
  every divergence we add is a future conflict we own.
- The kernel stays office-blind: no capability, framework, department, or
  entity instance name in kernel code (see `docs/ARCHITECTURE.md`). Office
  specifics are pack data.

## The One Rule

**You must understand your code.** If you cannot explain what your changes do
and how they interact with the rest of the system, your PR will be closed.

Using AI to write code is fine. Submitting AI-generated output without
understanding it is not.

If you use an agent, run it from the repo root so it picks up `AGENTS.md`
automatically. Your agent must follow the rules in that file.

## Contributor agreement

You keep the copyright on what you contribute. By opening a pull request you
agree that:

1. You wrote the contribution, or you have the right to submit it under these
   terms. If your employer owns your work, you have its permission.
2. You license the contribution to everyone under the project's license, the
   AGPL-3.0-only.
3. You also give Abdullah Alharbi a perpetual, worldwide, non-exclusive,
   royalty-free, irrevocable license to use, copy, change and distribute the
   contribution, to sublicense it, and to license it to others under any other
   terms, commercial licenses included. This covers your copyright, and any
   patent of yours that the contribution needs.

Write this line in your first pull request: "I agree to the contributor
agreement in CONTRIBUTING.md." Without it, the pull request is not merged.

No outside pull request will be merged until a lawyer has reviewed this agreement.

## Issues and PRs

Keep issues short, concrete, and worth reading:

- Keep it concise. If it does not fit on one screen, it is too long.
- State the bug or request clearly, and why it matters.
- If you want to implement the change yourself, say so.
- Engine bugs that reproduce on upstream pi should also be reported at
  [badlogic/pi-mono](https://github.com/badlogic/pi-mono) (check its
  CONTRIBUTING.md first — upstream runs a strict contribution gate).

## Before Submitting a PR

```bash
npm run check
./scripts/test.sh
```

Both must pass.

Do not edit `packages/*/CHANGELOG.md` released sections; see `AGENTS.md` for
changelog rules.

If you are adding a new provider to `packages/ai`, that change belongs
upstream — open it against pi-mono, then cherry-pick.

## Credit

The engine — agent harness, provider layer, TUI, coding-agent shell — is
[pi](https://pi.dev) by Mario Zechner and contributors, MIT licensed. pi's
original README is preserved at `docs/upstream-pi.md`; the divergence ledger
is `FORK-NOTES.md`.
